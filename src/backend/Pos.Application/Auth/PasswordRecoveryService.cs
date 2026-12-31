using System.Net;
using System.Net.Mail;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using Microsoft.EntityFrameworkCore;
using Pos.Application.Common;
using Pos.Domain.Security;
using Pos.Infrastructure.Persistence;

namespace Pos.Application.Auth;

public sealed class PasswordRecoveryService(
    CommerceDbContext db,
    IPasswordHasher passwordHasher,
    IConfiguration configuration,
    ILogger<PasswordRecoveryService> logger)
{
    private const string GenericMessage = "If an active account uses that email, password reset instructions have been sent.";

    public async Task<PasswordRecoveryMessage> RequestAsync(string? email, CancellationToken ct)
    {
        var normalized = email?.Trim().ToLowerInvariant();
        if (string.IsNullOrWhiteSpace(normalized) || normalized.Length > 240)
            return new(GenericMessage);

        var matchingUsers = await db.Users.AsNoTracking()
            .Where(x => x.IsActive && x.Email != null && ((x.Email.ToLower() == normalized) || (x.Username != null && x.Username.ToLower() == normalized)))
            .Take(2)
            .ToArrayAsync(ct);
        // Email can be shared across tenants. A unique username can disambiguate it;
        // never select an arbitrary account when the identifier matches more than one.
        if (matchingUsers.Length != 1) return new(GenericMessage);
        var user = matchingUsers[0];

        var token = Convert.ToBase64String(RandomNumberGenerator.GetBytes(48)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        var tokenHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));
        var now = DateTimeOffset.UtcNow;
        await using (var tx = await db.Database.BeginTransactionAsync(ct))
        {
            await TransactionLocks.LockAsync(db, $"password-recovery:{user.TenantId}:{user.Id}", ct);
            if (!await db.Users.AnyAsync(x => x.TenantId == user.TenantId && x.Id == user.Id && x.IsActive, ct)) return new(GenericMessage);
            var stale = await db.PasswordResetTokens.Where(x => x.TenantId == user.TenantId && x.UserId == user.Id && (x.UsedAtUtc != null || x.ExpiresAtUtc <= now)).ToArrayAsync(ct);
            db.PasswordResetTokens.RemoveRange(stale);
            var oldPending = await db.PasswordResetTokens.Where(x => x.TenantId == user.TenantId && x.UserId == user.Id && x.UsedAtUtc == null).ToArrayAsync(ct);
            db.PasswordResetTokens.RemoveRange(oldPending);
            db.PasswordResetTokens.Add(new PasswordResetToken { Id = Guid.NewGuid(), TenantId = user.TenantId, UserId = user.Id, TokenHash = tokenHash, ExpiresAtUtc = now.AddMinutes(30) });
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }

        try
        {
            await SendResetEmailAsync(user.Email!, user.DisplayName, token, ct);
        }
        catch (Exception error)
        {
            logger.LogError(error, "Could not send password recovery email for tenant {TenantId} user {UserId}", user.TenantId, user.Id);
            await db.PasswordResetTokens.Where(x => x.TenantId == user.TenantId && x.UserId == user.Id && x.TokenHash == tokenHash)
                .ExecuteDeleteAsync(ct);
        }
        return new(GenericMessage);
    }

    public async Task<PasswordRecoveryMessage> ResetAsync(string? token, string? password, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(password) || password.Length is < 12 or > 128)
            throw new AppValidationException(new Dictionary<string, string[]> { ["password"] = ["Use a password of 12-128 characters."] });
        if (string.IsNullOrWhiteSpace(token) || token.Length > 160)
            throw new AppValidationException(new Dictionary<string, string[]> { ["token"] = ["This reset link is invalid or expired. Request a new one."] });

        var tokenHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));
        var owner = await db.PasswordResetTokens.AsNoTracking().Where(x => x.TokenHash == tokenHash)
            .Select(x => new { x.TenantId, x.UserId }).SingleOrDefaultAsync(ct);
        if (owner is null)
            throw new AppValidationException(new Dictionary<string, string[]> { ["token"] = ["This reset link is invalid or expired. Request a new one."] });
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await TransactionLocks.LockAsync(db, $"password-recovery:{owner.TenantId}:{owner.UserId}", ct);
        var now = DateTimeOffset.UtcNow;
        var reset = await db.PasswordResetTokens.SingleOrDefaultAsync(x => x.TokenHash == tokenHash && x.UsedAtUtc == null && x.ExpiresAtUtc > now, ct);
        if (reset is null)
            throw new AppValidationException(new Dictionary<string, string[]> { ["token"] = ["This reset link is invalid or expired. Request a new one."] });

        var user = await db.Users.SingleOrDefaultAsync(x => x.TenantId == reset.TenantId && x.Id == reset.UserId && x.IsActive, ct);
        if (user is null)
            throw new AppValidationException(new Dictionary<string, string[]> { ["token"] = ["This reset link is invalid or expired. Request a new one."] });

        user.PasswordHash = passwordHasher.Hash(password);
        user.AuthVersion++;
        reset.UsedAtUtc = now;
        var otherTokens = await db.PasswordResetTokens.Where(x => x.TenantId == user.TenantId && x.UserId == user.Id && x.Id != reset.Id).ToArrayAsync(ct);
        db.PasswordResetTokens.RemoveRange(otherTokens);
        db.AuditLogs.Add(new AuditLog { Id = Guid.NewGuid(), TenantId = user.TenantId, ActorUserId = user.Id, Action = "PasswordResetByEmail", EntityName = "User", EntityId = user.Id, OccurredAtUtc = now,
            AfterJson = System.Text.Json.JsonSerializer.Serialize(new { SessionsRevoked = true, Method = "EmailRecovery" }) });
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return new("Password updated. Sign in with your new password.");
    }

    private async Task SendResetEmailAsync(string email, string displayName, string token, CancellationToken ct)
    {
        var settings = await db.PortalMailSettings.AsNoTracking().SingleOrDefaultAsync(x => x.Id == "global", ct);
        if (settings is null || string.IsNullOrWhiteSpace(settings.Host) || string.IsNullOrWhiteSpace(settings.SenderEmail) || string.IsNullOrWhiteSpace(settings.PasswordCiphertext))
            throw new InvalidOperationException("Owner console SMTP delivery is not configured.");
        var origin = configuration["PILOT_WEB_ORIGIN"]?.TrimEnd('/');
        if (!Uri.TryCreate(origin, UriKind.Absolute, out var baseUri) || baseUri.Scheme != Uri.UriSchemeHttps)
            throw new InvalidOperationException("PILOT_WEB_ORIGIN must be configured with the public HTTPS app origin.");
        var link = new Uri(baseUri, $"/forgot-password#token={Uri.EscapeDataString(token)}");
        var body = $"Hello {displayName},\n\nA password reset was requested for your Pilot POS account. This link expires in 30 minutes and can only be used once:\n\n{link}\n\nIf you did not request this, you can ignore this message. Your password will not change.\n";
        using var message = new MailMessage { From = new MailAddress(settings.SenderEmail, settings.SenderName), To = { email }, Subject = "Reset your Pilot POS password", Body = body, IsBodyHtml = false };
        var password = DecryptSecret(settings.PasswordCiphertext);
        using var smtp = new SmtpClient(settings.Host, settings.Port) { EnableSsl = settings.UseTls, DeliveryMethod = SmtpDeliveryMethod.Network,
            Credentials = new NetworkCredential(string.IsNullOrWhiteSpace(settings.Username) ? settings.SenderEmail : settings.Username, password) };
        await smtp.SendMailAsync(message, ct);
    }

    private string DecryptSecret(string value)
    {
        var bytes = Convert.FromBase64String(value);
        if (bytes.Length < 28) throw new InvalidOperationException("Saved SMTP credentials need to be re-entered.");
        var keyValue = configuration["PLATFORM_SECRET_ENCRYPTION_KEY"];
        if (string.IsNullOrWhiteSpace(keyValue) || Encoding.UTF8.GetByteCount(keyValue) < 32)
            throw new InvalidOperationException("PLATFORM_SECRET_ENCRYPTION_KEY is not configured.");
        var key = SHA256.HashData(Encoding.UTF8.GetBytes(keyValue));
        var plain = new byte[bytes.Length - 28];
        using var aes = new AesGcm(key, 16);
        aes.Decrypt(bytes.AsSpan(0, 12), bytes.AsSpan(28), bytes.AsSpan(12, 16), plain);
        return Encoding.UTF8.GetString(plain);
    }
}
