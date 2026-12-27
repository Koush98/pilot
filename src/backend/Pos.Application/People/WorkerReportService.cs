using Microsoft.EntityFrameworkCore;
using Pos.Application.Common;
using Pos.Application.Retail;
using Pos.Infrastructure.Persistence;

namespace Pos.Application.People;

public sealed record WorkerReportRow(Guid EmployeeId, string Code, string Worker, string JobTitle, Guid LocationId, string Location,
    int PresentDays, int HalfDays, int AbsentDays, int LeaveDays, int HolidayDays, int UnmarkedDays, int CompletedShifts,
    int WorkedMinutes, decimal MonthlySalary);

public sealed class WorkerReportService(CommerceDbContext db, ITenantContext tenant)
{
    public async Task<IReadOnlyList<WorkerReportRow>> GetAsync(DateOnly from, DateOnly to, Guid? locationId, CancellationToken ct)
    {
        if (from.Year < 2000 || to < from || to > DateOnly.FromDateTime(DateTime.UtcNow.AddDays(1)) || to.DayNumber - from.DayNumber > 366)
            throw RetailTransactions.Invalid("date", "Choose a valid range of up to 367 days.");
        var employees = await (from worker in db.Employees.AsNoTracking()
                               join location in db.Locations.AsNoTracking() on new { worker.TenantId, worker.LocationId } equals new { location.TenantId, LocationId = location.Id }
                               where worker.TenantId == tenant.TenantId && (!locationId.HasValue || worker.LocationId == locationId.Value)
                               orderby location.Name, worker.DisplayName
                               select new { worker.Id, worker.Code, worker.DisplayName, worker.JobTitle, worker.LocationId, Location = location.Name, worker.MonthlySalary }).ToArrayAsync(ct);
        var ids = employees.Select(x => x.Id).ToArray();
        var attendance = await db.EmployeeAttendances.AsNoTracking().Where(x => x.TenantId == tenant.TenantId && ids.Contains(x.EmployeeId) && x.BusinessDate >= from && x.BusinessDate <= to).ToArrayAsync(ct);
        return employees.Select(worker =>
        {
            var rows = attendance.Where(row => row.EmployeeId == worker.Id).ToArray();
            var minutes = rows.Where(row => row.CheckIn.HasValue && row.CheckOut.HasValue).Sum(row =>
            {
                var total = (int)(row.CheckOut!.Value - row.CheckIn!.Value).TotalMinutes;
                var pause = row.BreakIn.HasValue && row.BreakOut.HasValue ? (int)(row.BreakOut.Value - row.BreakIn.Value).TotalMinutes : 0;
                return Math.Max(0, total - pause);
            });
            return new WorkerReportRow(worker.Id, worker.Code, worker.DisplayName, worker.JobTitle, worker.LocationId, worker.Location,
                rows.Count(x => x.Status == AttendanceStatus.Present), rows.Count(x => x.Status == AttendanceStatus.HalfDay), rows.Count(x => x.Status == AttendanceStatus.Absent),
                rows.Count(x => x.Status == AttendanceStatus.Leave), rows.Count(x => x.Status == AttendanceStatus.Holiday),
                Math.Max(0, to.DayNumber - from.DayNumber + 1 - rows.Length), rows.Count(x => x.CheckIn.HasValue && x.CheckOut.HasValue), minutes, worker.MonthlySalary);
        }).ToArray();
    }
}
