using Pos.Domain.Tenancy;
using Pos.Infrastructure.Persistence;

namespace Pos.Application.Auth;

public static class TenantSubscriptionAccess
{
    public static DateOnly IndiaToday() => DateOnly.FromDateTime(DateTime.UtcNow.AddHours(5.5));

    public static bool IsAllowed(TenantStatus? tenantStatus, PortalSubscription? subscription, DateOnly today, bool enforceTrialExpiry = false)
    {
        if (tenantStatus != TenantStatus.Active) return false;
        if (subscription is null) return true;
        if (subscription.Status is PortalSubscriptionStatus.Suspended or PortalSubscriptionStatus.Cancelled) return false;
        if (subscription.RenewsOn is not { } renewal) return true;
        return subscription.Status == PortalSubscriptionStatus.Trial
            ? !enforceTrialExpiry || today < renewal.AddDays(14)
            : today <= renewal.AddDays(Math.Clamp(subscription.GraceDays, 0, 90));
    }

    public static bool CanAccessBilling(TenantStatus? tenantStatus, PortalSubscription? subscription) =>
        tenantStatus == TenantStatus.Active && subscription?.Status is not (PortalSubscriptionStatus.Suspended or PortalSubscriptionStatus.Cancelled);
}
