using System.Net.Mail;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using Microsoft.EntityFrameworkCore;
using Pos.Application.Auth;
using Pos.Application.Common;
using Pos.Domain.Tenancy;
using Pos.Infrastructure.Persistence;

namespace Pos.Application.Administration;

public sealed class PlatformAdministrationService(CommerceDbContext db, IConfiguration configuration, ILogger<PlatformAdministrationService> logger)
{
    public async Task<PlatformOverviewResponse> OverviewAsync(CancellationToken ct)
    {
        var tenantCount = await db.Tenants.CountAsync(ct);
        var active = await db.Tenants.CountAsync(t => t.Status == TenantStatus.Active, ct);
        var suspended = tenantCount - active;
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        var subscriptions = await db.PortalSubscriptions.AsNoTracking().ToArrayAsync(ct);
        var settings = await db.PortalMailSettings.AsNoTracking().SingleOrDefaultAsync(s => s.Id == "global", ct);
        var days = settings?.ReminderDaysBefore ?? 7;
        var due = subscriptions.Count(s => s.RenewsOn is { } renewal && renewal >= today && renewal <= today.AddDays(days)
            && s.Status is PortalSubscriptionStatus.Active or PortalSubscriptionStatus.Trial or PortalSubscriptionStatus.PastDue);
        var monthly = subscriptions.Where(s => s.Status == PortalSubscriptionStatus.Active && s.Currency == "INR")
            .Sum(s => s.Amount / Math.Max(1, s.BillingIntervalMonths));
        return new(tenantCount, active, suspended, subscriptions.Count(s => s.Status == PortalSubscriptionStatus.Trial), due, monthly, "INR");
    }

    public async Task<PlatformTenantPageResponse> TenantsAsync(string? search, int page, int pageSize, CancellationToken ct)
    {
        page = Math.Clamp(page, 1, 1_000_000);
        pageSize = Math.Clamp(pageSize, 1, 100);
        var query = db.Tenants.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim().ToLowerInvariant();
            query = query.Where(t => t.Name.ToLower().Contains(term) || db.Users.Any(u => u.TenantId == t.Id && u.Email != null && u.Email.ToLower().Contains(term)));
        }
        var count = await query.CountAsync(ct);
        var tenants = await query.OrderByDescending(t => t.CreatedAtUtc).ThenBy(t => t.Id).Skip((page - 1) * pageSize).Take(pageSize).ToArrayAsync(ct);
        var ids = tenants.Select(t => t.Id).ToArray();
        var users = await db.Users.AsNoTracking().Where(u => ids.Contains(u.TenantId)).Select(u => new { u.TenantId, u.Email, u.IsActive }).ToArrayAsync(ct);
        var storeCounts = await db.Locations.AsNoTracking().Where(l => ids.Contains(l.TenantId)).GroupBy(l => l.TenantId).Select(g => new { TenantId = g.Key, Count = g.Count() }).ToDictionaryAsync(x => x.TenantId, x => x.Count, ct);
        var itemCounts = await db.Products.AsNoTracking().Where(p => ids.Contains(p.TenantId) && p.IsActive).GroupBy(p => p.TenantId).Select(g => new { TenantId = g.Key, Count = g.Count() }).ToDictionaryAsync(x => x.TenantId, x => x.Count, ct);
        var subscriptions = await db.PortalSubscriptions.AsNoTracking().Where(s => ids.Contains(s.TenantId)).ToDictionaryAsync(s => s.TenantId, ct);
        return new(tenants.Select(tenant =>
        {
            var members = users.Where(u => u.TenantId == tenant.Id).ToArray();
            subscriptions.TryGetValue(tenant.Id, out var sub);
            var createdDate = DateOnly.FromDateTime(tenant.CreatedAtUtc.UtcDateTime);
            return new PlatformTenantResponse(tenant.Id, tenant.Name, tenant.Status.ToString(), tenant.CreatedAtUtc,
                members.Where(u => u.IsActive).Select(u => u.Email).FirstOrDefault(email => !string.IsNullOrWhiteSpace(email)), members.Length,
                storeCounts.GetValueOrDefault(tenant.Id), itemCounts.GetValueOrDefault(tenant.Id), sub?.PlanName ?? "Starter",
                EffectiveSubscriptionStatus(tenant.Status, sub, TenantSubscriptionAccess.IndiaToday()), sub?.Amount ?? 0, sub?.Currency ?? "INR", sub?.BillingIntervalMonths ?? 1,
                sub?.StartedOn ?? createdDate, sub?.RenewsOn, sub?.GraceDays ?? 7,
                sub?.BillingEmail ?? members.Select(u => u.Email).FirstOrDefault(email => !string.IsNullOrWhiteSpace(email)),
                sub?.Notes, sub?.LastReminderSentAtUtc, sub?.Version ?? 0);
        }).ToArray(), page, pageSize, count);
    }

    public async Task<PlatformTenantResponse> SaveSubscriptionAsync(Guid tenantId, SavePortalSubscriptionRequest request, CancellationToken ct)
    {
        var tenant = await db.Tenants.SingleOrDefaultAsync(t => t.Id == tenantId, ct) ?? throw new NotFoundException("Tenant not found.");
        var plan = Required(request.PlanName, 80, "Plan name");
        if (request.Amount < 0 || request.Amount > 100_000_000) throw Invalid("amount", "Enter an amount from 0 to 100,000,000.");
        if (request.Currency.Trim().Length != 3 || !request.Currency.All(char.IsLetter)) throw Invalid("currency", "Enter a three-letter currency code.");
        if (request.BillingIntervalMonths is < 1 or > 36) throw Invalid("billingIntervalMonths", "Choose an interval from 1 to 36 months.");
        if (request.GraceDays is < 0 or > 90) throw Invalid("graceDays", "Grace days must be between 0 and 90.");
        if (request.RenewsOn < request.StartedOn) throw Invalid("renewsOn", "Renewal date cannot come before the subscription start date.");
        if (!Enum.TryParse<PortalSubscriptionStatus>(request.Status, true, out var status)) throw Invalid("status", "Choose a valid subscription status.");
        var email = string.IsNullOrWhiteSpace(request.BillingEmail) ? null : request.BillingEmail.Trim().ToLowerInvariant();
        if (email is not null && (email.Length > 220 || !MailAddress.TryCreate(email, out _))) throw Invalid("billingEmail", "Enter a valid billing email address.");
        var subscription = await db.PortalSubscriptions.SingleOrDefaultAsync(s => s.TenantId == tenantId, ct);
        var before = subscription is null ? null : JsonSerializer.Serialize(new { subscription.PlanName, subscription.Status, subscription.Amount, subscription.Currency, subscription.BillingIntervalMonths, subscription.RenewsOn, subscription.GraceDays, TenantStatus = tenant.Status });
        if (subscription is null)
        {
            subscription = new PortalSubscription { TenantId = tenantId };
            db.PortalSubscriptions.Add(subscription);
        }
        else if (request.Version != subscription.Version) throw new ConflictException("Subscription changed. Refresh and retry.");
        subscription.PlanName = plan;
        subscription.Status = status;
        subscription.Amount = decimal.Round(request.Amount, 2, MidpointRounding.AwayFromZero);
        subscription.Currency = request.Currency.Trim().ToUpperInvariant();
        subscription.BillingIntervalMonths = request.BillingIntervalMonths;
        subscription.StartedOn = request.StartedOn;
        subscription.RenewsOn = request.RenewsOn;
        subscription.GraceDays = request.GraceDays;
        subscription.BillingEmail = email;
        subscription.Notes = string.IsNullOrWhiteSpace(request.Notes) ? null : request.Notes.Trim()[..Math.Min(request.Notes.Trim().Length, 1000)];
        subscription.UpdatedAtUtc = DateTimeOffset.UtcNow;
        if (subscription.Version > 0) subscription.Version++;
        tenant.Status = request.TenantEnabled && status is not (PortalSubscriptionStatus.Suspended or PortalSubscriptionStatus.Cancelled)
            ? TenantStatus.Active : TenantStatus.Suspended;
        db.AuditLogs.Add(new AuditLog { Id = Guid.NewGuid(), TenantId = tenantId, ActorUserId = null,
            Action = "PlatformSubscriptionUpdated", EntityName = "PortalSubscription", EntityId = tenantId, OccurredAtUtc = DateTimeOffset.UtcNow,
            BeforeJson = before, AfterJson = JsonSerializer.Serialize(new { subscription.PlanName, subscription.Status, subscription.Amount, subscription.Currency, subscription.BillingIntervalMonths, subscription.RenewsOn, subscription.GraceDays, TenantStatus = tenant.Status, Actor = "Platform owner key" }) });
        await db.SaveChangesAsync(ct);
        var member = await db.Users.AsNoTracking().Where(u => u.TenantId == tenantId).Select(u => u.Email).FirstOrDefaultAsync(ct);
        var locations = await db.Locations.CountAsync(l => l.TenantId == tenantId, ct);
        var products = await db.Products.CountAsync(p => p.TenantId == tenantId && p.IsActive, ct);
        return new(tenant.Id, tenant.Name, tenant.Status.ToString(), tenant.CreatedAtUtc, member, await db.Users.CountAsync(u => u.TenantId == tenantId, ct), locations, products,
            subscription.PlanName, subscription.Status.ToString(), subscription.Amount, subscription.Currency, subscription.BillingIntervalMonths,
            subscription.StartedOn, subscription.RenewsOn, subscription.GraceDays, subscription.BillingEmail, subscription.Notes,
            subscription.LastReminderSentAtUtc, subscription.Version);
    }

    public async Task<PortalPlanSettingsResponse> PlanSettingsAsync(CancellationToken ct)
    {
        var value = await db.PortalPlanSettings.AsNoTracking().SingleOrDefaultAsync(x => x.Id == "global", ct);
        return value is null ? new("Starter", 0, "INR", 1, 7, null, 0)
            : new(value.PlanName, value.Amount, value.Currency, value.BillingIntervalMonths, value.GraceDays, value.UpdatedAtUtc, value.Version);
    }

    public async Task<PortalPlanSettingsResponse> SavePlanSettingsAsync(SavePortalPlanSettingsRequest request, CancellationToken ct)
    {
        var plan = Required(request.PlanName, 80, "Plan name");
        if (request.Amount < 0 || request.Amount > 100_000_000) throw Invalid("amount", "Enter an amount from 0 to 100,000,000.");
        var currency = request.Currency.Trim().ToUpperInvariant();
        if (currency.Length != 3 || currency.Any(c => !char.IsAsciiLetter(c))) throw Invalid("currency", "Enter a three-letter currency code.");
        if (request.BillingIntervalMonths is < 1 or > 36) throw Invalid("billingIntervalMonths", "Choose an interval from 1 to 36 months.");
        if (request.GraceDays is < 0 or > 90) throw Invalid("graceDays", "Grace days must be between 0 and 90.");
        var settings = await db.PortalPlanSettings.SingleOrDefaultAsync(x => x.Id == "global", ct);
        if (settings is null)
        {
            if (request.Version is not (null or 0)) throw new ConflictException("Plan settings changed. Refresh and retry.");
            settings = new PortalPlanSettings();
            db.PortalPlanSettings.Add(settings);
        }
        else if (request.Version != settings.Version) throw new ConflictException("Plan settings changed. Refresh and retry.");
        settings.PlanName = plan;
        settings.Amount = decimal.Round(request.Amount, 2, MidpointRounding.AwayFromZero);
        settings.Currency = currency;
        settings.BillingIntervalMonths = request.BillingIntervalMonths;
        settings.GraceDays = request.GraceDays;
        settings.UpdatedAtUtc = DateTimeOffset.UtcNow;
        if (settings.Version > 0) settings.Version++;
        await db.SaveChangesAsync(ct);
        return new(settings.PlanName, settings.Amount, settings.Currency, settings.BillingIntervalMonths, settings.GraceDays, settings.UpdatedAtUtc, settings.Version);
    }

    public async Task<PortalMailSettingsResponse> MailSettingsAsync(CancellationToken ct)
    {
        var value = await db.PortalMailSettings.AsNoTracking().SingleOrDefaultAsync(s => s.Id == "global", ct);
        return MailResponse(value);
    }

    public async Task<PortalMailSettingsResponse> SaveMailSettingsAsync(SavePortalMailSettingsRequest request, CancellationToken ct)
    {
        var host = request.Host.Trim();
        var senderName = Required(request.SenderName, 160, "Sender name");
        var senderEmail = request.SenderEmail.Trim().ToLowerInvariant();
        if (host.Length > 255) throw Invalid("host", "SMTP host must be at most 255 characters.");
        if (request.Port is < 1 or > 65535) throw Invalid("port", "Choose a valid SMTP port.");
        if (!MailAddress.TryCreate(senderEmail, out var parsed) || parsed.Address != senderEmail) throw Invalid("senderEmail", "Enter a valid sender email.");
        if (request.ReminderDaysBefore is < 0 or > 90) throw Invalid("reminderDaysBefore", "Reminder lead time must be between 0 and 90 days.");
        var subject = Required(request.ReminderSubject, 200, "Email subject");
        var body = Required(request.ReminderBody, 5000, "Email message");
        var settings = await db.PortalMailSettings.SingleOrDefaultAsync(s => s.Id == "global", ct);
        if (settings is null) { settings = new PortalMailSettings(); db.PortalMailSettings.Add(settings); }
        else if (request.Version != settings.Version) throw new ConflictException("Email settings changed. Refresh and retry.");
        settings.Host = host;
        settings.Port = request.Port;
        settings.UseTls = request.UseTls;
        settings.SenderName = senderName;
        settings.SenderEmail = senderEmail;
        settings.Username = request.Username.Trim();
        settings.RenewalRemindersEnabled = request.RenewalRemindersEnabled;
        settings.ReminderDaysBefore = request.ReminderDaysBefore;
        settings.ReminderSubject = subject;
        settings.ReminderBody = body;
        if (!string.IsNullOrWhiteSpace(request.Password)) settings.PasswordCiphertext = EncryptSecret(request.Password);
        settings.UpdatedAtUtc = DateTimeOffset.UtcNow;
        if (settings.Version > 0) settings.Version++;
        await db.SaveChangesAsync(ct);
        return MailResponse(settings);
    }

    public async Task TestEmailAsync(string to, CancellationToken ct)
    {
        if (!MailAddress.TryCreate(to, out var parsed) || parsed.Address != to.Trim()) throw Invalid("to", "Enter a valid destination email.");
        var settings = await db.PortalMailSettings.AsNoTracking().SingleOrDefaultAsync(s => s.Id == "global", ct)
            ?? throw new ConflictException("Save SMTP settings before sending a test message.");
        await SendEmailAsync(settings, parsed.Address, "Pilot POS email test", "Your Pilot POS email delivery settings are working.", ct);
    }

    public async Task<PortalReminderRunResponse> SendDueRemindersAsync(bool manual, CancellationToken ct)
    {
        var settings = await db.PortalMailSettings.SingleOrDefaultAsync(s => s.Id == "global", ct);
        if (settings is null || !settings.RenewalRemindersEnabled || string.IsNullOrWhiteSpace(settings.Host))
            return new(0, 0, DateTimeOffset.UtcNow, "Renewal reminders are not enabled or SMTP is not configured.");
        var now = DateTimeOffset.UtcNow;
        var today = DateOnly.FromDateTime(now.UtcDateTime);
        var lastDay = today.AddDays(settings.ReminderDaysBefore);
        var due = await (from subscription in db.PortalSubscriptions
                         join tenant in db.Tenants on subscription.TenantId equals tenant.Id
                         where subscription.RenewsOn != null && subscription.RenewsOn >= today && subscription.RenewsOn <= lastDay
                            && subscription.BillingEmail != null
                            && (subscription.Status == PortalSubscriptionStatus.Active || subscription.Status == PortalSubscriptionStatus.Trial || subscription.Status == PortalSubscriptionStatus.PastDue)
                            && (subscription.LastReminderSentAtUtc == null || subscription.LastReminderSentAtUtc.Value.UtcDateTime.Date < now.UtcDateTime.Date)
                         select new { Subscription = subscription, Tenant = tenant }).ToArrayAsync(ct);
        var sent = 0;
        var skipped = 0;
        foreach (var item in due)
        {
            ct.ThrowIfCancellationRequested();
            try
            {
                var amount = $"{item.Subscription.Currency} {item.Subscription.Amount:N2}";
                var body = settings.ReminderBody.Replace("{{tenant}}", item.Tenant.Name, StringComparison.OrdinalIgnoreCase)
                    .Replace("{{plan}}", item.Subscription.PlanName, StringComparison.OrdinalIgnoreCase)
                    .Replace("{{renewal_date}}", item.Subscription.RenewsOn?.ToString("dd MMM yyyy", System.Globalization.CultureInfo.InvariantCulture) ?? "", StringComparison.OrdinalIgnoreCase)
                    .Replace("{{amount}}", amount, StringComparison.OrdinalIgnoreCase);
                await SendEmailAsync(settings, item.Subscription.BillingEmail!, settings.ReminderSubject.Replace("{{tenant}}", item.Tenant.Name, StringComparison.OrdinalIgnoreCase), body, ct);
                item.Subscription.LastReminderSentAtUtc = now;
                await db.SaveChangesAsync(ct);
                sent++;
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
            catch (Exception exception)
            {
                skipped++;
                logger.LogWarning(exception, "Could not send subscription reminder for tenant {TenantId}", item.Tenant.Id);
            }
        }
        return new(sent, skipped, DateTimeOffset.UtcNow, manual ? "Reminder run finished." : "Scheduled reminder run finished.");
    }

    private async Task SendEmailAsync(PortalMailSettings settings, string to, string subject, string body, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(settings.Host) || string.IsNullOrWhiteSpace(settings.SenderEmail) || string.IsNullOrWhiteSpace(settings.PasswordCiphertext))
            throw new ConflictException("Complete SMTP host, sender, username, and password settings first.");
        using var message = new MailMessage { From = new MailAddress(settings.SenderEmail, settings.SenderName), Subject = subject, Body = body, IsBodyHtml = false };
        message.To.Add(to);
        using var smtp = new SmtpClient(settings.Host, settings.Port) { EnableSsl = settings.UseTls, DeliveryMethod = SmtpDeliveryMethod.Network };
        if (!string.IsNullOrWhiteSpace(settings.Username)) smtp.Credentials = new System.Net.NetworkCredential(settings.Username, DecryptSecret(settings.PasswordCiphertext));
        else smtp.Credentials = new System.Net.NetworkCredential(settings.SenderEmail, DecryptSecret(settings.PasswordCiphertext));
        await smtp.SendMailAsync(message, ct);
    }

    private string EncryptSecret(string value)
    {
        var key = SecretKey();
        var nonce = RandomNumberGenerator.GetBytes(12);
        var plain = Encoding.UTF8.GetBytes(value);
        var encrypted = new byte[plain.Length];
        var tag = new byte[16];
        using (var aes = new AesGcm(key, tag.Length)) aes.Encrypt(nonce, plain, encrypted, tag);
        return Convert.ToBase64String([.. nonce, .. tag, .. encrypted]);
    }

    private string DecryptSecret(string value)
    {
        var bytes = Convert.FromBase64String(value);
        if (bytes.Length < 28) throw new ConflictException("SMTP password could not be decrypted. Re-enter the password.");
        var plain = new byte[bytes.Length - 28];
        try
        {
            using var aes = new AesGcm(SecretKey(), 16);
            aes.Decrypt(bytes.AsSpan(0, 12), bytes.AsSpan(28), bytes.AsSpan(12, 16), plain);
            return Encoding.UTF8.GetString(plain);
        }
        catch (CryptographicException) { throw new ConflictException("SMTP password could not be decrypted. Re-enter the password."); }
    }

    private byte[] SecretKey()
    {
        var value = configuration["PLATFORM_SECRET_ENCRYPTION_KEY"];
        if (string.IsNullOrWhiteSpace(value) || Encoding.UTF8.GetByteCount(value) < 32)
            throw new ConflictException("Configure PLATFORM_SECRET_ENCRYPTION_KEY with at least 32 characters on the API before saving SMTP credentials.");
        return SHA256.HashData(Encoding.UTF8.GetBytes(value));
    }

    private static PortalMailSettingsResponse MailResponse(PortalMailSettings? value) => value is null
        ? new("", 587, true, "Pilot POS", "", "", false, true, 7,
            "Your Pilot POS subscription is due soon", "Hello {{tenant}}, your {{plan}} subscription renews on {{renewal_date}} for {{amount}}. Please contact Pilot POS support if you need help.", null, 0)
        : new(value.Host, value.Port, value.UseTls, value.SenderName, value.SenderEmail, value.Username,
            value.PasswordCiphertext.Length > 0, value.RenewalRemindersEnabled, value.ReminderDaysBefore, value.ReminderSubject,
            value.ReminderBody, value.UpdatedAtUtc, value.Version);

    private string EffectiveSubscriptionStatus(TenantStatus tenantStatus, PortalSubscription? subscription, DateOnly today)
    {
        if (subscription is null) return tenantStatus == TenantStatus.Active ? "Active" : "Suspended";
        if (tenantStatus == TenantStatus.Active && subscription.Status is (PortalSubscriptionStatus.Active or PortalSubscriptionStatus.Trial)
            && !TenantSubscriptionAccess.IsAllowed(tenantStatus, subscription, today, string.Equals(configuration["PILOT_ENFORCE_TRIAL_EXPIRY"], "true", StringComparison.OrdinalIgnoreCase))) return PortalSubscriptionStatus.PastDue.ToString();
        return subscription.Status.ToString();
    }

    private static string Required(string? value, int max, string label)
    {
        var trimmed = value?.Trim();
        return !string.IsNullOrWhiteSpace(trimmed) && trimmed.Length <= max ? trimmed : throw Invalid(label, $"{label} is required and must be at most {max} characters.");
    }
    private static AppValidationException Invalid(string field, string message) => new(new Dictionary<string, string[]> { [field] = [message] });
}
