using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Pos.Application.Auth;
using Pos.Infrastructure.Persistence;

namespace Pos.Integration.Tests;

public sealed class SubscriptionPaymentTests
{
    [Fact]
    public void Trial_testing_access_stays_open_and_future_extension_has_a_clear_boundary()
    {
        var today = TenantSubscriptionAccess.IndiaToday();
        var trial = new PortalSubscription { Status = PortalSubscriptionStatus.Trial, RenewsOn = today.AddDays(-14) };
        Assert.True(TenantSubscriptionAccess.IsAllowed(Pos.Domain.Tenancy.TenantStatus.Active, trial, today));
        Assert.True(TenantSubscriptionAccess.IsAllowed(Pos.Domain.Tenancy.TenantStatus.Active, trial, today.AddDays(-1), true));
        Assert.False(TenantSubscriptionAccess.IsAllowed(Pos.Domain.Tenancy.TenantStatus.Active, trial, today, true));
        trial.Status = PortalSubscriptionStatus.Suspended;
        Assert.False(TenantSubscriptionAccess.IsAllowed(Pos.Domain.Tenancy.TenantStatus.Active, trial, today));
    }

    [Fact]
    public async Task Expired_trial_keeps_shop_access_during_testing()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        factory.Services.GetRequiredService<Microsoft.Extensions.Configuration.IConfiguration>()["PILOT_ENFORCE_TRIAL_EXPIRY"] = "false";
        var today = TenantSubscriptionAccess.IndiaToday();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<CommerceDbContext>();
            var owner = await db.Users.SingleAsync(x => x.Email == "admin@example.test");
            db.PortalSubscriptions.Add(new PortalSubscription { TenantId = owner.TenantId, StartedOn = today.AddDays(-60), RenewsOn = today.AddDays(-46), Status = PortalSubscriptionStatus.Trial, Amount = 299, Currency = "INR" });
            await db.SaveChangesAsync();
        }
        var response = await client.PostAsJsonAsync("/api/v1/auth/login", new LoginRequest("admin@example.test", "ChangeMe123!"));
        response.EnsureSuccessStatusCode();
        var login = (await response.Content.ReadFromJsonAsync<LoginData>())!;
        Assert.False(login.BillingOnly);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", login.AccessToken);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/v1/products")).StatusCode);
    }

    [Fact]
    public async Task Expired_trial_allows_owner_to_submit_payment_but_blocks_shop_until_reviewed()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var today = TenantSubscriptionAccess.IndiaToday();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<CommerceDbContext>();
            var owner = await db.Users.SingleAsync(x => x.Email == "admin@example.test");
            db.PortalSubscriptions.Add(new PortalSubscription { TenantId = owner.TenantId, StartedOn = today.AddDays(-28),
                RenewsOn = today.AddDays(-14), Status = PortalSubscriptionStatus.Trial, Amount = 500, Currency = "INR", BillingIntervalMonths = 1, GraceDays = 7 });
            await db.SaveChangesAsync();
        }

        var loginResponse = await client.PostAsJsonAsync("/api/v1/auth/login", new LoginRequest("admin@example.test", "ChangeMe123!"));
        loginResponse.EnsureSuccessStatusCode();
        var login = (await loginResponse.Content.ReadFromJsonAsync<LoginData>())!;
        Assert.True(login.BillingOnly);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", login.AccessToken);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/v1/products")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/v1/subscription")).StatusCode);
        var request = await client.PostAsJsonAsync("/api/v1/subscription/manual-payment", new { method = "UPI", reference = "UTR12345", notes = "Transfer sent" });
        request.EnsureSuccessStatusCode();
        var payment = (await request.Content.ReadFromJsonAsync<PaymentData>())!;
        Assert.Equal("Pending", payment.Status);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/v1/products")).StatusCode);

        using var admin = factory.CreateClient();
        admin.DefaultRequestHeaders.Add("X-Platform-Admin-Key", "test-platform-owner-key");
        var approval = await admin.PostAsJsonAsync($"/api/v1/platform-admin/payments/{payment.Id}/review", new { approve = true, notes = "Verified" });
        approval.EnsureSuccessStatusCode();
        Assert.Equal("Paid", (await approval.Content.ReadFromJsonAsync<PaymentData>())!.Status);
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PostAsJsonAsync($"/api/v1/platform-admin/payments/{payment.Id}/review", new { approve = true })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/v1/products")).StatusCode);
        await using var check = factory.Services.CreateAsyncScope();
        var subscription = await check.ServiceProvider.GetRequiredService<CommerceDbContext>().PortalSubscriptions.SingleAsync();
        Assert.Equal(today.AddMonths(1), subscription.RenewsOn);
    }

    [Fact]
    public async Task Invalid_webhook_signature_never_renews_a_subscription()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        using var body = new StringContent("{\"event\":\"payment.captured\"}", System.Text.Encoding.UTF8, "application/json");
        client.DefaultRequestHeaders.Add("X-Razorpay-Signature", "00");
        var response = await client.PostAsync("/api/v1/subscription/razorpay/webhook", body);
        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        await using var scope = factory.Services.CreateAsyncScope();
        Assert.Empty(await scope.ServiceProvider.GetRequiredService<CommerceDbContext>().PortalPayments.ToArrayAsync());
    }

    [Fact]
    public async Task Captured_webhook_is_idempotent_and_does_not_unsuspend_a_shop()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var today = TenantSubscriptionAccess.IndiaToday();
        Guid tenantId;
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<CommerceDbContext>();
            tenantId = (await db.Users.SingleAsync(x => x.Email == "admin@example.test")).TenantId;
            var shop = await db.Tenants.SingleAsync(x => x.Id == tenantId);
            shop.Status = Pos.Domain.Tenancy.TenantStatus.Suspended;
            db.PortalSubscriptions.Add(new PortalSubscription { TenantId = tenantId, StartedOn = today.AddDays(-14),
                RenewsOn = today, Status = PortalSubscriptionStatus.Suspended, Amount = 500, Currency = "INR", BillingIntervalMonths = 12 });
            db.PortalPayments.Add(new PortalPayment { Id = Guid.NewGuid(), TenantId = tenantId, Method = "Razorpay",
                ProviderOrderId = "order_test", Amount = 500, Currency = "INR", BillingIntervalMonths = 1 });
            await db.SaveChangesAsync();
        }
        var raw = "{\"event\":\"payment.captured\",\"payload\":{\"payment\":{\"entity\":{\"id\":\"pay_test\",\"order_id\":\"order_test\",\"amount\":50000,\"currency\":\"INR\"}}}}";
        var signature = Convert.ToHexStringLower(System.Security.Cryptography.HMACSHA256.HashData(
            System.Text.Encoding.UTF8.GetBytes("test-webhook-secret"), System.Text.Encoding.UTF8.GetBytes(raw)));
        client.DefaultRequestHeaders.Add("X-Razorpay-Signature", signature);
        for (var i = 0; i < 2; i++)
        {
            using var body = new StringContent(raw, System.Text.Encoding.UTF8, "application/json");
            Assert.Equal(HttpStatusCode.OK, (await client.PostAsync("/api/v1/subscription/razorpay/webhook", body)).StatusCode);
        }
        await using var check = factory.Services.CreateAsyncScope();
        var result = check.ServiceProvider.GetRequiredService<CommerceDbContext>();
        Assert.Equal(Pos.Domain.Tenancy.TenantStatus.Suspended, (await result.Tenants.SingleAsync(x => x.Id == tenantId)).Status);
        var subscription = await result.PortalSubscriptions.SingleAsync(x => x.TenantId == tenantId);
        Assert.Equal(PortalSubscriptionStatus.Suspended, subscription.Status);
        Assert.Equal(today.AddMonths(1), subscription.RenewsOn);
        Assert.Equal(PortalPaymentStatus.Paid, (await result.PortalPayments.SingleAsync()).Status);
    }

    private sealed record LoginData(string AccessToken, bool BillingOnly);
    private sealed record PaymentData(Guid Id, string Status);
}
