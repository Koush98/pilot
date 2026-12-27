using System.Data;
using Microsoft.EntityFrameworkCore;
using Pos.Application.Common;
using Pos.Application.Retail;
using Pos.Infrastructure.Persistence;

namespace Pos.Application.People;

public sealed record PaySlipResponse(Guid Id, Guid EmployeeId, string Code, string EmployeeName, string JobTitle, Guid LocationId, string LocationName,
    DateOnly PeriodStart, DateOnly PeriodEnd, decimal MonthlySalary, decimal GrossPay, int PresentDays, int HalfDays, int AbsentDays,
    int LeaveDays, int HolidayDays, int UnmarkedDays, decimal Deduction, decimal NetPay, DateTimeOffset GeneratedAtUtc);

public sealed class PayrollService(CommerceDbContext db, ITenantContext tenant)
{
    public async Task<IReadOnlyList<PaySlipResponse>> ListAsync(int year, int month, CancellationToken ct)
    {
        var periodStart = PeriodStart(year, month);
        return await Query(db.EmployeePaySlips.AsNoTracking().Where(x => x.TenantId == tenant.TenantId && x.PeriodStart == periodStart)).ToArrayAsync(ct);
    }

    public async Task<IReadOnlyList<PaySlipResponse>> GenerateAsync(int year, int month, CancellationToken ct)
    {
        var periodStart = PeriodStart(year, month);
        var periodEnd = periodStart.AddMonths(1).AddDays(-1);
        if (periodEnd >= DateOnly.FromDateTime(DateTime.UtcNow)) throw RetailTransactions.Invalid("period", "Payslips can be generated after the month is complete.");
        await GenerateForTenantAsync(db, tenant.TenantId, periodStart, ct);
        return await ListAsync(year, month, ct);
    }

    public async Task<IReadOnlyList<PaySlipResponse>> MyListAsync(CancellationToken ct)
    {
        var employeeId = await db.Employees.AsNoTracking().Where(x => x.TenantId == tenant.TenantId && x.UserId == tenant.UserId)
            .Select(x => (Guid?)x.Id).SingleOrDefaultAsync(ct) ?? throw new NotFoundException("This sign-in is not linked to a worker profile.");
        return await Query(db.EmployeePaySlips.AsNoTracking().Where(x => x.TenantId == tenant.TenantId && x.EmployeeId == employeeId))
            .OrderByDescending(x => x.PeriodStart).Take(24).ToArrayAsync(ct);
    }

    public static async Task GenerateForTenantAsync(CommerceDbContext db, Guid tenantId, DateOnly periodStart, CancellationToken ct)
    {
        var periodEnd = periodStart.AddMonths(1).AddDays(-1);
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        await TransactionLocks.LockAsync(db, $"payroll:{tenantId}:{periodStart:yyyyMM}", ct);
        var existingIds = await db.EmployeePaySlips.Where(x => x.TenantId == tenantId && x.PeriodStart == periodStart)
            .Select(x => x.EmployeeId).ToArrayAsync(ct);
        var employees = await db.Employees.Where(x => x.TenantId == tenantId && x.MonthlySalary > 0 && x.JoinedOn <= periodEnd && !existingIds.Contains(x.Id))
            .ToArrayAsync(ct);
        if (employees.Length == 0) { await tx.CommitAsync(ct); return; }
        var employeeIds = employees.Select(x => x.Id).ToArray();
        var attendances = await db.EmployeeAttendances.AsNoTracking().Where(x => x.TenantId == tenantId && employeeIds.Contains(x.EmployeeId) &&
            x.BusinessDate >= periodStart && x.BusinessDate <= periodEnd).ToArrayAsync(ct);
        var now = DateTimeOffset.UtcNow;
        foreach (var employee in employees)
        {
            var firstEligibleDay = employee.JoinedOn > periodStart ? employee.JoinedOn : periodStart;
            var eligibleDays = periodEnd.DayNumber - firstEligibleDay.DayNumber + 1;
            var rows = attendances.Where(x => x.EmployeeId == employee.Id && x.BusinessDate >= firstEligibleDay).ToArray();
            var present = rows.Count(x => x.Status == AttendanceStatus.Present);
            var half = rows.Count(x => x.Status == AttendanceStatus.HalfDay);
            var absent = rows.Count(x => x.Status == AttendanceStatus.Absent);
            var leave = rows.Count(x => x.Status == AttendanceStatus.Leave);
            var holiday = rows.Count(x => x.Status == AttendanceStatus.Holiday);
            var daysInMonth = DateTime.DaysInMonth(periodStart.Year, periodStart.Month);
            var dailyRate = employee.MonthlySalary / daysInMonth;
            var gross = decimal.Round(employee.MonthlySalary * eligibleDays / daysInMonth, 2, MidpointRounding.AwayFromZero);
            var deduction = decimal.Round(dailyRate * (absent + half / 2m), 2, MidpointRounding.AwayFromZero);
            deduction = Math.Min(gross, deduction);
            db.EmployeePaySlips.Add(new EmployeePaySlip { Id = Guid.NewGuid(), TenantId = tenantId, EmployeeId = employee.Id,
                PeriodStart = periodStart, PeriodEnd = periodEnd, MonthlySalary = employee.MonthlySalary, GrossPay = gross,
                PresentDays = present, HalfDays = half, AbsentDays = absent, LeaveDays = leave, HolidayDays = holiday,
                UnmarkedDays = Math.Max(0, eligibleDays - rows.Length), Deduction = deduction, NetPay = gross - deduction, GeneratedAtUtc = now });
            db.AuditLogs.Add(new AuditLog { Id = Guid.NewGuid(), TenantId = tenantId, ActorUserId = null, Action = "PaySlipGenerated",
                EntityName = "EmployeePaySlip", EntityId = employee.Id, OccurredAtUtc = now,
                AfterJson = System.Text.Json.JsonSerializer.Serialize(new { EmployeeId = employee.Id, PeriodStart = periodStart, PeriodEnd = periodEnd, GrossPay = gross, Deduction = deduction, NetPay = gross - deduction }) });
        }
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }

    private IQueryable<PaySlipResponse> Query(IQueryable<EmployeePaySlip> slips) =>
        from slip in slips
        join employee in db.Employees.AsNoTracking().Where(x => x.TenantId == tenant.TenantId) on new { slip.TenantId, slip.EmployeeId } equals new { employee.TenantId, EmployeeId = employee.Id }
        join location in db.Locations.AsNoTracking().Where(x => x.TenantId == tenant.TenantId) on new { employee.TenantId, employee.LocationId } equals new { location.TenantId, LocationId = location.Id }
        select new PaySlipResponse(slip.Id, employee.Id, employee.Code, employee.DisplayName, employee.JobTitle, location.Id, location.Name,
            slip.PeriodStart, slip.PeriodEnd, slip.MonthlySalary, slip.GrossPay, slip.PresentDays, slip.HalfDays, slip.AbsentDays,
            slip.LeaveDays, slip.HolidayDays, slip.UnmarkedDays, slip.Deduction, slip.NetPay, slip.GeneratedAtUtc);

    private static DateOnly PeriodStart(int year, int month)
    {
        if (year is < 2000 or > 9998 || month is < 1 or > 12) throw RetailTransactions.Invalid("period", "Choose a valid payslip month.");
        return new DateOnly(year, month, 1);
    }
}
