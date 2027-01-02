using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Pos.Application.Auth;
using Pos.Application.Common;
using Pos.Application.People;
using Pos.Application.Tenancy;
using Pos.Domain.Identity;
using Pos.Infrastructure.Persistence;
using Xunit;

namespace Pos.Postgres.Tests;

[Collection(PostgresCollection.Name)]
public sealed class AttendanceWorkflowTests
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter() } };

    [Fact]
    public async Task Owner_profile_and_multiple_breaks_produce_correct_india_time_and_report_hours()
    {
        await using var factory = await PostgresTestAppFactory.CreateAsync();
        using var admin = await Login(factory, "admin@example.test");
        using var cashier = await Login(factory, "cashier@example.test");
        var boot = (await admin.GetFromJsonAsync<BootstrapResponse>("/api/v1/tenancy/bootstrap", Json))!;
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync("/api/v1/people/me")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await cashier.PostAsJsonAsync("/api/v1/people/me/attendance-profile", new EnableSelfAttendanceRequest(boot.LocationId), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.PostAsJsonAsync("/api/v1/people/me/attendance-profile", new EnableSelfAttendanceRequest(Guid.NewGuid()), Json)).StatusCode);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<CommerceDbContext>();
        var owner = await db.Users.AsNoTracking().SingleAsync(x => x.Email == "admin@example.test");
        var context = new TestTenant(owner.TenantId, owner.Id);
        var zone = TimeZoneInfo.FindSystemTimeZoneById(OperatingSystem.IsWindows() ? "India Standard Time" : "Asia/Kolkata");
        var date = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(DateTimeOffset.UtcNow, zone).DateTime);
        var clock = new TestClock(IndiaInstant(date, 9, 0));
        var service = new AttendanceService(db, context, clock);
        var enabled = await service.EnableSelfAsync(new EnableSelfAttendanceRequest(boot.LocationId), CancellationToken.None);
        var replay = await service.EnableSelfAsync(new EnableSelfAttendanceRequest(boot.LocationId), CancellationToken.None);
        Assert.Equal(enabled.Employee.Id, replay.Employee.Id);
        Assert.Equal(1, await db.Employees.CountAsync(x => x.TenantId == owner.TenantId && x.UserId == owner.Id));
        Assert.Contains(await service.DayAsync(date, CancellationToken.None), row => row.EmployeeId == enabled.Employee.Id);
        Assert.Equal(new TimeOnly(9, 0), (await service.CheckInAsync(CancellationToken.None)).CheckIn);
        clock.Now = IndiaInstant(date, 10, 0); await service.BreakInAsync(CancellationToken.None);
        clock.Now = IndiaInstant(date, 10, 15); await service.BreakOutAsync(CancellationToken.None);
        clock.Now = IndiaInstant(date, 11, 0); await service.BreakInAsync(CancellationToken.None);
        clock.Now = IndiaInstant(date, 11, 10);
        await Assert.ThrowsAsync<ConflictException>(() => service.CheckOutAsync(CancellationToken.None));
        clock.Now = IndiaInstant(date, 11, 30); await service.BreakOutAsync(CancellationToken.None);
        clock.Now = IndiaInstant(date, 17, 0); var completed = await service.CheckOutAsync(CancellationToken.None);
        Assert.Equal(2700, completed.CompletedBreakSeconds);
        Assert.Equal(26100, completed.WorkedSeconds);
        var report = Assert.Single(await new WorkerReportService(db, context).GetAsync(date, date, null, CancellationToken.None));
        Assert.Equal(435, report.WorkedMinutes);
        var corrected = await service.SaveAsync(new SaveAttendanceRequest(enabled.Employee.Id, date, AttendanceStatus.Present,
            new TimeOnly(9, 0), new TimeOnly(17, 0), new TimeOnly(11, 0), new TimeOnly(11, 20), "Corrected"), CancellationToken.None);
        Assert.Equal(2100, corrected.CompletedBreakSeconds);
        Assert.Equal(26700, corrected.WorkedSeconds);
        Assert.Equal(445, Assert.Single(await new WorkerReportService(db, context).GetAsync(date, date, null, CancellationToken.None)).WorkedMinutes);
    }

    [Fact]
    public async Task Migration_preserves_the_existing_completed_break()
    {
        await using var factory = await PostgresTestAppFactory.CreateAsync();
        using var admin = await Login(factory, "admin@example.test");
        var boot = (await admin.GetFromJsonAsync<BootstrapResponse>("/api/v1/tenancy/bootstrap", Json))!;
        var profile = await admin.PostAsJsonAsync("/api/v1/people/me/attendance-profile", new EnableSelfAttendanceRequest(boot.LocationId), Json);
        Assert.True(profile.IsSuccessStatusCode, await profile.Content.ReadAsStringAsync());
        var self = (await profile.Content.ReadFromJsonAsync<WorkerSelfResponse>(Json))!;
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<CommerceDbContext>();
        var owner = await db.Users.AsNoTracking().SingleAsync(x => x.Email == "admin@example.test");
        var date = new DateOnly(2026, 12, 1);
        db.EmployeeAttendances.Add(new EmployeeAttendance { Id = Guid.NewGuid(), TenantId = owner.TenantId, EmployeeId = self.Employee.Id,
            BusinessDate = date, Status = AttendanceStatus.Present, CheckIn = new(9, 0), CheckOut = new(17, 0),
            BreakIn = new(12, 0), BreakOut = new(12, 45), MarkedByUserId = owner.Id });
        await db.SaveChangesAsync();
        // The factory database is disposable. Recreate the immediately previous schema to exercise upgrade with existing rows.
        await db.Database.ExecuteSqlRawAsync("ALTER TABLE employee_attendances DROP COLUMN \"CompletedBreakSeconds\"");
        await db.Database.ExecuteSqlRawAsync("DELETE FROM \"__EFMigrationsHistory\" WHERE \"MigrationId\" = '20270102083225_TrackCompletedAttendanceBreaks'");
        await db.Database.MigrateAsync();
        db.ChangeTracker.Clear();
        Assert.Equal(2700, (await db.EmployeeAttendances.AsNoTracking().SingleAsync()).CompletedBreakSeconds);
        Assert.Equal(435, Assert.Single(await new WorkerReportService(db, new TestTenant(owner.TenantId, owner.Id)).GetAsync(date, date, null, CancellationToken.None)).WorkedMinutes);
    }

    private static DateTimeOffset IndiaInstant(DateOnly date, int hour, int minute) => new(date.Year, date.Month, date.Day, hour, minute, 0, TimeSpan.FromMinutes(330));
    private sealed class TestClock(DateTimeOffset now) : TimeProvider { public DateTimeOffset Now { get; set; } = now; public override DateTimeOffset GetUtcNow() => Now.ToUniversalTime(); }
    private sealed class TestTenant(Guid tenantId, Guid userId) : ITenantContext { public Guid TenantId => tenantId; public Guid UserId => userId; public bool HasPermission(Permission permission) => true; }
    private static async Task<HttpClient> Login(PostgresTestAppFactory factory, string email)
    {
        var client = factory.CreateClient();
        var response = await client.PostAsJsonAsync("/api/v1/auth/login", new LoginRequest(email, "ChangeMe123!"), Json);
        response.EnsureSuccessStatusCode();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", (await response.Content.ReadFromJsonAsync<LoginResponse>(Json))!.AccessToken);
        return client;
    }
}
