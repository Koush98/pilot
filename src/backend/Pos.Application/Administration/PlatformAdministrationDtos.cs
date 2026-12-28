namespace Pos.Application.Administration;

public sealed record PlatformOverviewResponse(int TenantCount, int ActiveTenants, int SuspendedTenants, int TrialSubscriptions,
    int RenewalsDueSoon, decimal MonthlyRecurringRevenue, string Currency);
public sealed record PlatformTenantResponse(Guid TenantId, string TenantName, string TenantStatus, DateTimeOffset CreatedAtUtc,
    string? OwnerEmail, int UserCount, int StoreCount, int ItemCount, string PlanName, string SubscriptionStatus,
    decimal Amount, string Currency, int BillingIntervalMonths, DateOnly StartedOn, DateOnly? RenewsOn,
    int GraceDays, string? BillingEmail, string? Notes, DateTimeOffset? LastReminderSentAtUtc, long Version);
public sealed record SavePortalSubscriptionRequest(string PlanName, string Status, decimal Amount, string Currency,
    int BillingIntervalMonths, DateOnly StartedOn, DateOnly? RenewsOn, int GraceDays, string? BillingEmail,
    string? Notes, bool TenantEnabled, long? Version);
public sealed record PlatformTenantPageResponse(IReadOnlyList<PlatformTenantResponse> Items, int Page, int PageSize, int TotalCount);
public sealed record PortalMailSettingsResponse(string Host, int Port, bool UseTls, string SenderName, string SenderEmail,
    string Username, bool HasPassword, bool RenewalRemindersEnabled, int ReminderDaysBefore,
    string ReminderSubject, string ReminderBody, DateTimeOffset? UpdatedAtUtc, long Version);
public sealed record SavePortalMailSettingsRequest(string Host, int Port, bool UseTls, string SenderName,
    string SenderEmail, string Username, string? Password, bool RenewalRemindersEnabled, int ReminderDaysBefore,
    string ReminderSubject, string ReminderBody, long? Version);
public sealed record SendTestPortalEmailRequest(string To);
public sealed record PortalReminderRunResponse(int Sent, int Skipped, DateTimeOffset CompletedAtUtc, string Message);
