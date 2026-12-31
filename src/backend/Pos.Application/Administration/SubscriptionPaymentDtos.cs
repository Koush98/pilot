namespace Pos.Application.Administration;

public sealed record TenantSubscriptionResponse(string TenantName, string PlanName, string Status, decimal Amount,
    string Currency, int BillingIntervalMonths, DateOnly StartedOn, DateOnly? RenewsOn, int GraceDays,
    string? BillingEmail, bool BillingOnly, bool TrialExpiryEnforced, string? RazorpayKeyId, string? UpiId, string? BankName,
    string? BankAccountName, string? BankAccountNumber, string? BankIfsc, string? PaymentInstructions,
    IReadOnlyList<PortalPaymentResponse> Payments);
public sealed record PortalPaymentResponse(Guid Id, decimal Amount, string Currency, string Method, string Status,
    string? ProviderOrderId, string? ProviderPaymentId, string? Reference, string? Notes,
    DateTimeOffset CreatedAtUtc, DateTimeOffset? ReviewedAtUtc, string TenantName, string? BillingEmail);
public sealed record CreatePortalPaymentOrderResponse(Guid PaymentId, string KeyId, string OrderId,
    long AmountPaise, string Currency, string BusinessName, string BillingEmail);
public sealed record VerifyPortalPaymentRequest(Guid PaymentId, string RazorpayOrderId, string RazorpayPaymentId, string RazorpaySignature);
public sealed record SubmitManualPortalPaymentRequest(string Method, string Reference, string? Notes);
public sealed record ReviewPortalPaymentRequest(bool Approve, string? Notes);
public sealed record PortalPlanSettingsResponse(string PlanName, decimal Amount, string Currency, int BillingIntervalMonths,
    int GraceDays, DateTimeOffset? UpdatedAtUtc, long Version);
public sealed record SavePortalPlanSettingsRequest(string PlanName, decimal Amount, string Currency,
    int BillingIntervalMonths, int GraceDays, long? Version);
