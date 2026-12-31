using System.Data;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.EntityFrameworkCore;
using Pos.Application.Auth;
using Pos.Application.Common;
using Pos.Infrastructure.Persistence;

namespace Pos.Application.Administration;

public sealed class SubscriptionPaymentService(CommerceDbContext db, ITenantContext tenant, IConfiguration config, HttpClient http)
{
    public async Task<TenantSubscriptionResponse> CurrentAsync(bool billingOnly, CancellationToken ct)
    {
        var shop = await db.Tenants.AsNoTracking().SingleAsync(x => x.Id == tenant.TenantId, ct);
        var subscription = await db.PortalSubscriptions.AsNoTracking().SingleOrDefaultAsync(x => x.TenantId == tenant.TenantId, ct);
        var payments = await db.PortalPayments.AsNoTracking().Where(x => x.TenantId == tenant.TenantId)
            .OrderByDescending(x => x.CreatedAtUtc).Take(20).Select(x => new PortalPaymentResponse(x.Id, x.Amount, x.Currency,
                x.Method, x.Status.ToString(), x.ProviderOrderId, x.ProviderPaymentId, x.Reference, x.Notes,
                x.CreatedAtUtc, x.ReviewedAtUtc, shop.Name, subscription == null ? null : subscription.BillingEmail)).ToArrayAsync(ct);
        var ownerEmail = subscription?.BillingEmail ?? await db.Users.AsNoTracking().Where(x => x.TenantId == tenant.TenantId)
            .OrderBy(x => x.CreatedAtUtc).Select(x => x.Email).FirstOrDefaultAsync(ct);
        var canUseGateway = !string.IsNullOrWhiteSpace(config["RAZORPAY_KEY_ID"]) && !string.IsNullOrWhiteSpace(config["RAZORPAY_KEY_SECRET"]);
        var effectiveStatus = billingOnly && subscription is not null && subscription.Status is (PortalSubscriptionStatus.Trial or PortalSubscriptionStatus.Active)
            ? PortalSubscriptionStatus.PastDue.ToString() : subscription?.Status.ToString() ?? "Active";
        return new(shop.Name, subscription?.PlanName ?? "Starter", effectiveStatus,
            subscription?.Amount ?? 0, subscription?.Currency ?? "INR", subscription?.BillingIntervalMonths ?? 1,
            subscription?.StartedOn ?? DateOnly.FromDateTime(shop.CreatedAtUtc.UtcDateTime), subscription?.RenewsOn,
            subscription?.GraceDays ?? 7, ownerEmail, billingOnly, string.Equals(config["PILOT_ENFORCE_TRIAL_EXPIRY"], "true", StringComparison.OrdinalIgnoreCase), canUseGateway ? config["RAZORPAY_KEY_ID"] : null,
            CleanConfig("PILOT_PAYMENT_UPI_ID"), CleanConfig("PILOT_PAYMENT_BANK_NAME"), CleanConfig("PILOT_PAYMENT_BANK_ACCOUNT_NAME"),
            CleanConfig("PILOT_PAYMENT_BANK_ACCOUNT_NUMBER"), CleanConfig("PILOT_PAYMENT_BANK_IFSC"), CleanConfig("PILOT_PAYMENT_INSTRUCTIONS"), payments);
    }

    public async Task<CreatePortalPaymentOrderResponse> CreateOrderAsync(CancellationToken ct)
    {
        var subscription = await RequirePayableSubscription(ct);
        var keyId = config["RAZORPAY_KEY_ID"];
        var secret = config["RAZORPAY_KEY_SECRET"];
        if (string.IsNullOrWhiteSpace(keyId) || string.IsNullOrWhiteSpace(secret)) throw new ConflictException("Online payments are not configured yet. Use UPI or bank transfer, or contact Pilot support.");
        var amountPaise = checked((long)decimal.Round(subscription.Amount * 100m, 0, MidpointRounding.AwayFromZero));
        var payment = new PortalPayment { Id = Guid.NewGuid(), TenantId = tenant.TenantId, Amount = subscription.Amount, BillingIntervalMonths = subscription.BillingIntervalMonths,
            Currency = subscription.Currency, Method = "Razorpay", Status = PortalPaymentStatus.Pending };
        using var request = new HttpRequestMessage(HttpMethod.Post, "https://api.razorpay.com/v1/orders");
        request.Headers.Authorization = new AuthenticationHeaderValue("Basic", Convert.ToBase64String(Encoding.UTF8.GetBytes($"{keyId}:{secret}")));
        request.Content = JsonContent.Create(new { amount = amountPaise, currency = subscription.Currency, receipt = payment.Id.ToString("N"), notes = new { tenant_id = tenant.TenantId.ToString(), payment_id = payment.Id.ToString() } });
        using var response = await http.SendAsync(request, ct);
        if (!response.IsSuccessStatusCode) throw new ConflictException("Razorpay could not create a payment order. Try again or use bank transfer.");
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
        var orderId = json.RootElement.GetProperty("id").GetString() ?? throw new ConflictException("Razorpay returned an invalid order.");
        payment.ProviderOrderId = orderId;
        db.PortalPayments.Add(payment);
        await db.SaveChangesAsync(ct);
        return new(payment.Id, keyId, orderId, amountPaise, subscription.Currency, "Pilot POS", subscription.BillingEmail ?? "");
    }

    public async Task<PortalPaymentResponse> VerifyOrderAsync(VerifyPortalPaymentRequest request, CancellationToken ct)
    {
        var payment = await db.PortalPayments.AsNoTracking().SingleOrDefaultAsync(x => x.Id == request.PaymentId && x.TenantId == tenant.TenantId, ct)
            ?? throw new NotFoundException("Payment order not found.");
        if (payment.Status == PortalPaymentStatus.Paid && payment.ProviderPaymentId == request.RazorpayPaymentId) return ToResponse(payment);
        if (payment.Status != PortalPaymentStatus.Pending || payment.ProviderOrderId != request.RazorpayOrderId)
            throw new ConflictException("This payment order is no longer pending. Refresh the subscription page.");
        var secret = config["RAZORPAY_KEY_SECRET"] ?? throw new ConflictException("Online payments are not configured.");
        var expected = Convert.ToHexStringLower(HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), Encoding.UTF8.GetBytes($"{request.RazorpayOrderId}|{request.RazorpayPaymentId}")));
        if (!FixedHexEquals(expected, request.RazorpaySignature)) throw new ForbiddenException("Razorpay payment signature is invalid.");
        using var verifyRequest = new HttpRequestMessage(HttpMethod.Get, $"https://api.razorpay.com/v1/payments/{Uri.EscapeDataString(request.RazorpayPaymentId)}");
        var keyId = config["RAZORPAY_KEY_ID"] ?? "";
        verifyRequest.Headers.Authorization = new AuthenticationHeaderValue("Basic", Convert.ToBase64String(Encoding.UTF8.GetBytes($"{keyId}:{secret}")));
        using var response = await http.SendAsync(verifyRequest, ct);
        if (!response.IsSuccessStatusCode) throw new ConflictException("Could not verify payment with Razorpay. It remains pending; refresh shortly.");
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
        var root = json.RootElement;
        if (root.GetProperty("order_id").GetString() != payment.ProviderOrderId || root.GetProperty("status").GetString() != "captured"
            || root.GetProperty("amount").GetInt64() != checked((long)(payment.Amount * 100m))
            || root.GetProperty("currency").GetString() != payment.Currency)
            throw new ConflictException("Razorpay has not confirmed this payment as captured for the expected amount.");
        return await MarkRazorpayPaidAsync(request.RazorpayOrderId, request.RazorpayPaymentId,
            checked((long)(payment.Amount * 100m)), payment.Currency, tenant.TenantId, ct);
    }

    public async Task ProcessRazorpayWebhookAsync(byte[] payload, string signature, CancellationToken ct)
    {
        var webhookSecret = config["RAZORPAY_WEBHOOK_SECRET"];
        if (string.IsNullOrWhiteSpace(webhookSecret)) throw new ConflictException("Razorpay webhook verification is not configured.");
        var expected = Convert.ToHexStringLower(HMACSHA256.HashData(Encoding.UTF8.GetBytes(webhookSecret), payload));
        if (!FixedHexEquals(expected, signature)) throw new ForbiddenException("Razorpay webhook signature is invalid.");
        using var json = JsonDocument.Parse(payload);
        if (json.RootElement.TryGetProperty("event", out var eventName) && eventName.GetString() is "payment.captured" or "order.paid")
        {
            if (!json.RootElement.TryGetProperty("payload", out var eventPayload)
                || !eventPayload.TryGetProperty("payment", out var paymentPayload)
                || !paymentPayload.TryGetProperty("entity", out var entity)) return;
            var orderId = entity.TryGetProperty("order_id", out var orderValue) ? orderValue.GetString() : null;
            var paymentId = entity.TryGetProperty("id", out var idValue) ? idValue.GetString() : null;
            var currency = entity.TryGetProperty("currency", out var currencyValue) ? currencyValue.GetString() : null;
            var amount = entity.TryGetProperty("amount", out var amountValue) ? amountValue.GetInt64() : 0;
            if (string.IsNullOrWhiteSpace(orderId) || string.IsNullOrWhiteSpace(paymentId) || string.IsNullOrWhiteSpace(currency))
                throw new ConflictException("Razorpay webhook payment data is incomplete.");
            await MarkRazorpayPaidAsync(orderId, paymentId, amount, currency, null, ct);
        }
    }

    public async Task<PortalPaymentResponse> SubmitManualAsync(SubmitManualPortalPaymentRequest request, CancellationToken ct)
    {
        var subscription = await RequirePayableSubscription(ct);
        var method = request.Method?.Trim() ?? "";
        if (method is not ("UPI" or "BankTransfer")) throw Invalid("method", "Choose UPI or Bank transfer.");
        if (method == "UPI" && string.IsNullOrWhiteSpace(config["PILOT_PAYMENT_UPI_ID"])) throw new ConflictException("UPI transfers are not configured yet.");
        if (method == "BankTransfer" && string.IsNullOrWhiteSpace(config["PILOT_PAYMENT_BANK_NAME"])) throw new ConflictException("Bank transfers are not configured yet.");
        var reference = (request.Reference?.Trim() ?? "").ToUpperInvariant();
        if (reference.Length is < 4 or > 160) throw Invalid("reference", "Enter a transaction reference between 4 and 160 characters.");
        if (await db.PortalPayments.AnyAsync(x => x.Reference == reference && (x.Status == PortalPaymentStatus.Pending || x.Status == PortalPaymentStatus.Paid), ct))
            throw new ConflictException("This transaction reference has already been submitted for review.");
        if (await db.PortalPayments.AnyAsync(x => x.TenantId == tenant.TenantId && x.Status == PortalPaymentStatus.Pending && x.Method == method, ct))
            throw new ConflictException("A payment request for this method is already awaiting review.");
        var payment = new PortalPayment { Id = Guid.NewGuid(), TenantId = tenant.TenantId, Amount = subscription.Amount, BillingIntervalMonths = subscription.BillingIntervalMonths,
            Currency = subscription.Currency, Method = method, Status = PortalPaymentStatus.Pending,
            Reference = reference, Notes = string.IsNullOrWhiteSpace(request.Notes) ? null : request.Notes.Trim()[..Math.Min(request.Notes.Trim().Length, 500)] };
        db.PortalPayments.Add(payment);
        await db.SaveChangesAsync(ct);
        return ToResponse(payment);
    }

    public async Task<IReadOnlyList<PortalPaymentResponse>> AdminPaymentsAsync(string? status, CancellationToken ct)
    {
        var query = from payment in db.PortalPayments.AsNoTracking()
                    join tenantRow in db.Tenants.AsNoTracking() on payment.TenantId equals tenantRow.Id
                    join subRow in db.PortalSubscriptions.AsNoTracking() on payment.TenantId equals subRow.TenantId into subs
                    from subscription in subs.DefaultIfEmpty()
                    select new { payment, tenantRow.Name, BillingEmail = subscription == null ? null : subscription.BillingEmail };
        if (!string.IsNullOrWhiteSpace(status) && Enum.TryParse<PortalPaymentStatus>(status, true, out var parsed)) query = query.Where(x => x.payment.Status == parsed);
        return await query.OrderBy(x => x.payment.Status == PortalPaymentStatus.Pending && x.payment.Method != "Razorpay" ? 0 : 1)
            .ThenByDescending(x => x.payment.CreatedAtUtc).Take(200).Select(x => new PortalPaymentResponse(x.payment.Id,
            x.payment.Amount, x.payment.Currency, x.payment.Method, x.payment.Status.ToString(), x.payment.ProviderOrderId,
            x.payment.ProviderPaymentId, x.payment.Reference, x.payment.Notes, x.payment.CreatedAtUtc, x.payment.ReviewedAtUtc,
            x.Name, x.BillingEmail)).ToArrayAsync(ct);
    }

    public async Task<PortalPaymentResponse> ReviewManualAsync(Guid paymentId, ReviewPortalPaymentRequest request, CancellationToken ct)
    {
        var tenantId = await db.PortalPayments.AsNoTracking().Where(x => x.Id == paymentId).Select(x => (Guid?)x.TenantId).SingleOrDefaultAsync(ct)
            ?? throw new NotFoundException("Payment request not found.");
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        await TransactionLocks.LockAsync(db, $"portal-subscription:{tenantId}", ct);
        var payment = await db.PortalPayments.SingleOrDefaultAsync(x => x.Id == paymentId, ct) ?? throw new NotFoundException("Payment request not found.");
        if (payment.Method == "Razorpay") throw new ConflictException("Razorpay payments must be verified automatically.");
        if (payment.Status != PortalPaymentStatus.Pending) throw new ConflictException("This payment request has already been reviewed.");
        payment.Status = request.Approve ? PortalPaymentStatus.Paid : PortalPaymentStatus.Rejected;
        payment.ReviewedAtUtc = DateTimeOffset.UtcNow;
        if (!string.IsNullOrWhiteSpace(request.Notes))
        {
            var combined = string.IsNullOrWhiteSpace(payment.Notes) ? request.Notes.Trim() : $"{payment.Notes} | Review: {request.Notes.Trim()}";
            payment.Notes = combined[..Math.Min(combined.Length, 500)];
        }
        if (request.Approve) await ActivateSubscriptionAsync(payment, ct);
        db.AuditLogs.Add(new AuditLog { Id = Guid.NewGuid(), TenantId = payment.TenantId, ActorUserId = null,
            Action = request.Approve ? "PlatformPaymentApproved" : "PlatformPaymentRejected", EntityName = "PortalPayment", EntityId = payment.Id,
            OccurredAtUtc = DateTimeOffset.UtcNow, AfterJson = JsonSerializer.Serialize(new { payment.Method, payment.Amount, payment.Currency, payment.Reference, Actor = "Platform owner key" }) });
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ToResponse(payment);
    }

    private async Task<PortalSubscription> RequirePayableSubscription(CancellationToken ct)
    {
        var subscription = await db.PortalSubscriptions.SingleOrDefaultAsync(x => x.TenantId == tenant.TenantId, ct)
            ?? throw new ConflictException("Subscription pricing has not been set. Contact Pilot support.");
        if (subscription.Amount <= 0) throw new ConflictException("Subscription pricing has not been set. Contact Pilot support.");
        if (subscription.Status is PortalSubscriptionStatus.Suspended or PortalSubscriptionStatus.Cancelled)
            throw new ConflictException("This subscription is suspended. Contact Pilot support to restore access.");
        return subscription;
    }

    private async Task ActivateSubscriptionAsync(PortalPayment payment, CancellationToken ct)
    {
        var subscription = await db.PortalSubscriptions.SingleOrDefaultAsync(x => x.TenantId == payment.TenantId, ct)
            ?? throw new ConflictException("Subscription record is missing.");
        var today = TenantSubscriptionAccess.IndiaToday();
        var baseDate = subscription.RenewsOn is { } renewal && renewal >= today ? renewal : today;
        subscription.StartedOn = subscription.RenewsOn is { } current && current >= today ? current : today;
        subscription.RenewsOn = baseDate.AddMonths(Math.Clamp(payment.BillingIntervalMonths, 1, 36));
        if (subscription.Status is not (PortalSubscriptionStatus.Suspended or PortalSubscriptionStatus.Cancelled))
            subscription.Status = PortalSubscriptionStatus.Active;
        subscription.UpdatedAtUtc = DateTimeOffset.UtcNow;
        subscription.Version++;
        // A payment must not override a separate platform suspension or cancellation.
    }

    private async Task<PortalPaymentResponse> MarkRazorpayPaidAsync(string orderId, string paymentId, long amountPaise,
        string currency, Guid? requiredTenantId, CancellationToken ct)
    {
        var tenantId = await db.PortalPayments.AsNoTracking().Where(x => x.ProviderOrderId == orderId
            && (requiredTenantId == null || x.TenantId == requiredTenantId)).Select(x => (Guid?)x.TenantId).SingleOrDefaultAsync(ct)
            ?? throw new NotFoundException("Payment order not found.");
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        await TransactionLocks.LockAsync(db, $"portal-subscription:{tenantId}", ct);
        var payment = await db.PortalPayments.SingleOrDefaultAsync(x => x.ProviderOrderId == orderId
            && (requiredTenantId == null || x.TenantId == requiredTenantId), ct)
            ?? throw new NotFoundException("Payment order not found.");
        if (payment.Status == PortalPaymentStatus.Paid && payment.ProviderPaymentId == paymentId)
        {
            await tx.CommitAsync(ct);
            return ToResponse(payment);
        }
        if (payment.Status != PortalPaymentStatus.Pending) throw new ConflictException("This payment order is no longer pending.");
        if (amountPaise != checked((long)(payment.Amount * 100m)) || !string.Equals(currency, payment.Currency, StringComparison.OrdinalIgnoreCase))
            throw new ConflictException("Razorpay payment amount or currency does not match the saved order.");
        payment.ProviderPaymentId = paymentId;
        payment.Status = PortalPaymentStatus.Paid;
        payment.ReviewedAtUtc = DateTimeOffset.UtcNow;
        await ActivateSubscriptionAsync(payment, ct);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ToResponse(payment);
    }

    private string? CleanConfig(string key) => string.IsNullOrWhiteSpace(config[key]) ? null : config[key]!.Trim();
    private static bool FixedHexEquals(string expected, string supplied)
    {
        try { var bytes = Convert.FromHexString(supplied); return CryptographicOperations.FixedTimeEquals(Convert.FromHexString(expected), bytes); }
        catch (FormatException) { return false; }
    }
    private static PortalPaymentResponse ToResponse(PortalPayment payment) => new(payment.Id, payment.Amount, payment.Currency,
        payment.Method, payment.Status.ToString(), payment.ProviderOrderId, payment.ProviderPaymentId, payment.Reference,
        payment.Notes, payment.CreatedAtUtc, payment.ReviewedAtUtc, "", null);
    private static AppValidationException Invalid(string field, string message) => new(new Dictionary<string, string[]> { [field] = [message] });
}
