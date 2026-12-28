using Pos.Application.Administration;

namespace Pos.Api;

public sealed class PortalReminderWorker(IServiceScopeFactory scopes, ILogger<PortalReminderWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromHours(6));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                var service = scope.ServiceProvider.GetRequiredService<PlatformAdministrationService>();
                var result = await service.SendDueRemindersAsync(false, stoppingToken);
                if (result.Sent > 0) logger.LogInformation("Sent {ReminderCount} portal subscription reminders", result.Sent);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { return; }
            catch (Exception exception) { logger.LogError(exception, "Portal subscription reminder run failed"); }
        }
    }
}
