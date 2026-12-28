using Pos.Domain.Tenancy;
using Pos.Infrastructure.Persistence;

namespace Pos.Application.Auth;

public static class TenantSubscriptionAccess
{
    public static DateOnly IndiaToday() => DateOnly.FromDateTime(DateTime.UtcNow.AddHours(5.5));

    public static bool IsAllowed(TenantStatus? tenantStatus, PortalSubscription? subscription, DateOnly today)
    {
        if (tenantStatus != TenantStatus.Active) return false;
        if (subscription is null) return true;
        if (subscription.Status is PortalSubscriptionStatus.Suspended or PortalSubscriptionStatus.Cancelled) return false;
        return subscription.RenewsOn is not { } renewal || today <= renewal.AddDays(Math.Clamp(subscription.GraceDays, 0, 90));
    }
}
