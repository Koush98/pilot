using Microsoft.EntityFrameworkCore;
using Pos.Application.People;
using Pos.Infrastructure.Persistence;

namespace Pos.Api;

public sealed class PayrollGenerationWorker(IServiceScopeFactory scopeFactory, ILogger<PayrollGenerationWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await using var scope = scopeFactory.CreateAsyncScope();
                var db = scope.ServiceProvider.GetRequiredService<CommerceDbContext>();
                var today = BusinessToday();
                var periodStart = new DateOnly(today.Year, today.Month, 1).AddMonths(-1);
                var tenantIds = await db.Tenants.AsNoTracking().Where(x => x.Status == Pos.Domain.Tenancy.TenantStatus.Active)
                    .Select(x => x.Id).ToArrayAsync(stoppingToken);
                foreach (var tenantId in tenantIds)
                    await PayrollService.GenerateForTenantAsync(db, tenantId, periodStart, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { return; }
            catch (Exception error) { logger.LogError(error, "Monthly employee payslips could not be generated."); }

            try { await Task.Delay(TimeSpan.FromHours(6), stoppingToken); }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { return; }
        }
    }

    private static DateOnly BusinessToday()
    {
        var zone = TimeZoneInfo.FindSystemTimeZoneById(OperatingSystem.IsWindows() ? "India Standard Time" : "Asia/Kolkata");
        return DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(DateTimeOffset.UtcNow, zone).DateTime);
    }
}
