using System.Data;
using Microsoft.EntityFrameworkCore;
using Pos.Application.Common;
using Pos.Application.Retail;
using Pos.Infrastructure.Persistence;

namespace Pos.Application.People;

public sealed record AttendanceRow(Guid EmployeeId, Guid LocationId, string Code, string EmployeeName, string LocationName, DateOnly BusinessDate,
    string? Status, TimeOnly? CheckIn, TimeOnly? CheckOut, TimeOnly? BreakIn, TimeOnly? BreakOut, string Note, long? Version,
    int CompletedBreakSeconds = 0, int? WorkedSeconds = null);
public sealed record SaveAttendanceRequest(Guid EmployeeId, DateOnly BusinessDate, AttendanceStatus Status,
    TimeOnly? CheckIn, TimeOnly? CheckOut, TimeOnly? BreakIn, TimeOnly? BreakOut, string? Note);
public sealed record WorkerSelfResponse(EmployeeResponse Employee, AttendanceRow Attendance);
public sealed record EnableSelfAttendanceRequest(Guid LocationId);

public sealed class AttendanceService(CommerceDbContext db, ITenantContext tenant, TimeProvider clock)
{
    public async Task<WorkerSelfResponse> EnableSelfAsync(EnableSelfAttendanceRequest request, CancellationToken ct)
    {
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        await TransactionLocks.LockAsync(db, $"employees:{tenant.TenantId}", ct);
        var user = await db.Users.SingleOrDefaultAsync(x => x.TenantId == tenant.TenantId && x.Id == tenant.UserId && x.IsActive, ct)
            ?? throw new NotFoundException("Active account not found.");
        var existing = await db.Employees.SingleOrDefaultAsync(x => x.TenantId == tenant.TenantId && x.UserId == tenant.UserId, ct);
        if (existing is not null && !existing.IsActive) throw new ConflictException("Your worker profile is inactive. Ask an administrator to reactivate it.");
        if (existing is null)
        {
            if (!await db.Locations.AnyAsync(x => x.TenantId == tenant.TenantId && x.Id == request.LocationId, ct))
                throw new NotFoundException("Work location not found.");
            var employee = new Employee { Id = Guid.NewGuid(), TenantId = tenant.TenantId, UserId = user.Id,
                ClientGeneratedId = Guid.NewGuid(), RequestHash = RetailTransactions.Hash(new { SelfUserId = user.Id }),
                Code = $"ME-{Guid.NewGuid():N}"[..32], DisplayName = user.DisplayName, LocationId = request.LocationId,
                JobTitle = "", Address = "", MonthlySalary = 0, JoinedOn = DateOnly.FromDateTime(BusinessLocalNow()), IsActive = true };
            db.Employees.Add(employee);
            db.AuditLogs.Add(new AuditLog { Id = Guid.NewGuid(), TenantId = tenant.TenantId, ActorUserId = tenant.UserId,
                Action = "SelfAttendanceEnabled", EntityName = "Employee", EntityId = employee.Id, OccurredAtUtc = DateTimeOffset.UtcNow,
                AfterJson = System.Text.Json.JsonSerializer.Serialize(new { employee.LocationId }) });
            await db.SaveChangesAsync(ct);
        }
        await tx.CommitAsync(ct);
        return await MeAsync(ct);
    }

    public async Task<WorkerSelfResponse> MeAsync(CancellationToken ct)
    {
        var employee = await (from item in db.Employees.AsNoTracking()
                              join location in db.Locations.AsNoTracking() on new { item.TenantId, item.LocationId } equals new { location.TenantId, LocationId = location.Id }
                              join user in db.Users.AsNoTracking() on item.UserId equals (Guid?)user.Id
                              where item.TenantId == tenant.TenantId && item.IsActive && user.IsActive && user.TenantId == tenant.TenantId && user.Id == tenant.UserId
                              select new EmployeeResponse(item.Id, item.Code, item.DisplayName, location.Id, location.Name, item.JobTitle,
                                  item.Address, item.MonthlySalary, item.JoinedOn, item.IsActive, user.Username, Array.Empty<Guid>(), item.Version)).SingleOrDefaultAsync(ct)
            ?? throw new NotFoundException("This sign-in is not linked to a worker profile.");
        var date = DateOnly.FromDateTime(BusinessLocalNow());
        var record = await db.EmployeeAttendances.AsNoTracking().SingleOrDefaultAsync(x => x.TenantId == tenant.TenantId && x.EmployeeId == employee.Id && x.BusinessDate == date, ct);
        return new(employee, ToRow(employee, date, record));
    }

    public async Task<AttendanceRow> CheckInAsync(CancellationToken ct)
    {
        var localNow = BusinessLocalNow(); var date = DateOnly.FromDateTime(localNow); var now = TimeOnly.FromDateTime(localNow);
        var employee = await LinkedEmployeeAsync(ct);
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        await TransactionLocks.LockAsync(db, $"attendance:{tenant.TenantId}:{employee.Id}:{date:yyyyMMdd}", ct);
        var record = await db.EmployeeAttendances.SingleOrDefaultAsync(x => x.TenantId == tenant.TenantId && x.EmployeeId == employee.Id && x.BusinessDate == date, ct);
        if (record?.CheckIn is not null) throw new ConflictException("You have already checked in today.");
        if (record is null)
        {
            record = new EmployeeAttendance { Id = Guid.NewGuid(), TenantId = tenant.TenantId, EmployeeId = employee.Id, BusinessDate = date };
            db.EmployeeAttendances.Add(record);
        }
        record.Status = AttendanceStatus.Present; record.CheckIn = now; record.CheckOut = null; record.BreakIn = null; record.BreakOut = null; record.CompletedBreakSeconds = 0; record.MarkedByUserId = tenant.UserId;
        record.Note = string.IsNullOrWhiteSpace(record.Note) ? "Worker check-in" : record.Note;
        db.AuditLogs.Add(new AuditLog { Id = Guid.NewGuid(), TenantId = tenant.TenantId, ActorUserId = tenant.UserId,
            Action = "WorkerCheckedIn", EntityName = "EmployeeAttendance", EntityId = record.Id, OccurredAtUtc = DateTimeOffset.UtcNow,
            AfterJson = System.Text.Json.JsonSerializer.Serialize(new { employee.Id, date, CheckIn = now }) });
        await db.SaveChangesAsync(ct); await tx.CommitAsync(ct);
        return ToRow(employee, date, record);
    }

    public async Task<AttendanceRow> CheckOutAsync(CancellationToken ct)
    {
        var localNow = BusinessLocalNow(); var date = DateOnly.FromDateTime(localNow); var now = TimeOnly.FromDateTime(localNow);
        var employee = await LinkedEmployeeAsync(ct);
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
        await TransactionLocks.LockAsync(db, $"attendance:{tenant.TenantId}:{employee.Id}:{date:yyyyMMdd}", ct);
        var record = await db.EmployeeAttendances.SingleOrDefaultAsync(x => x.TenantId == tenant.TenantId && x.EmployeeId == employee.Id && x.BusinessDate == date, ct)
            ?? throw new ConflictException("Check in before checking out.");
        if (record.CheckIn is null || record.Status is not (AttendanceStatus.Present or AttendanceStatus.HalfDay))
            throw new ConflictException("Check in before checking out.");
        if (record.CheckOut is not null) throw new ConflictException("You have already checked out today.");
        if (record.BreakIn is not null && record.BreakOut is null) throw new ConflictException("End the current break before checking out.");
        if (now <= record.CheckIn) throw new ConflictException("Check-out time must be later than check-in.");
        record.CheckOut = now; record.MarkedByUserId = tenant.UserId;
        db.AuditLogs.Add(new AuditLog { Id = Guid.NewGuid(), TenantId = tenant.TenantId, ActorUserId = tenant.UserId,
            Action = "WorkerCheckedOut", EntityName = "EmployeeAttendance", EntityId = record.Id, OccurredAtUtc = DateTimeOffset.UtcNow,
            AfterJson = System.Text.Json.JsonSerializer.Serialize(new { employee.Id, date, CheckOut = now }) });
        await db.SaveChangesAsync(ct); await tx.CommitAsync(ct);
        return ToRow(employee, date, record);
    }

    public async Task<AttendanceRow> BreakInAsync(CancellationToken ct) => await SetBreakAsync(true, ct);
    public async Task<AttendanceRow> BreakOutAsync(CancellationToken ct) => await SetBreakAsync(false, ct);

    private async Task<AttendanceRow> SetBreakAsync(bool start, CancellationToken ct)
    {
        var localNow = BusinessLocalNow(); var date = DateOnly.FromDateTime(localNow); var now = TimeOnly.FromDateTime(localNow);
        var employee = await LinkedEmployeeAsync(ct);
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        await TransactionLocks.LockAsync(db, $"attendance:{tenant.TenantId}:{employee.Id}:{date:yyyyMMdd}", ct);
        var record = await db.EmployeeAttendances.SingleOrDefaultAsync(x => x.TenantId == tenant.TenantId && x.EmployeeId == employee.Id && x.BusinessDate == date, ct)
            ?? throw new ConflictException("Check in before recording a break.");
        if (record.CheckIn is null || record.CheckOut is not null) throw new ConflictException("Breaks can be recorded during an active shift.");
        if (start)
        {
            if (record.BreakIn is not null && record.BreakOut is null) throw new ConflictException("Your break is already in progress.");
            if (now <= record.CheckIn || record.BreakOut is not null && now <= record.BreakOut) throw new ConflictException("Break start must be later than check-in and the last break.");
            record.BreakIn = now; record.BreakOut = null;
        }
        else
        {
            if (record.BreakIn is null || record.BreakOut is not null) throw new ConflictException("Start a break before ending it.");
            if (now <= record.BreakIn) throw new ConflictException("Break end must be later than break start.");
            record.BreakOut = now;
            record.CompletedBreakSeconds += (int)(now - record.BreakIn.Value).TotalSeconds;
        }
        record.MarkedByUserId = tenant.UserId;
        db.AuditLogs.Add(new AuditLog { Id = Guid.NewGuid(), TenantId = tenant.TenantId, ActorUserId = tenant.UserId,
            Action = start ? "WorkerBreakStarted" : "WorkerBreakEnded", EntityName = "EmployeeAttendance", EntityId = record.Id,
            OccurredAtUtc = DateTimeOffset.UtcNow, AfterJson = System.Text.Json.JsonSerializer.Serialize(new { employee.Id, date, Time = now, record.CompletedBreakSeconds }) });
        await db.SaveChangesAsync(ct); await tx.CommitAsync(ct);
        return ToRow(employee, date, record);
    }

    public async Task<AttendanceRow[]> DayAsync(DateOnly date, CancellationToken ct)
    {
        ValidateDate(date);
        var employees = await (from employee in db.Employees.AsNoTracking()
                               join location in db.Locations.AsNoTracking() on new { employee.TenantId, employee.LocationId } equals new { location.TenantId, LocationId = location.Id }
                               where employee.TenantId == tenant.TenantId && employee.IsActive
                               orderby location.Name, employee.DisplayName, employee.Code
                               select new { employee.Id, employee.LocationId, employee.Code, employee.DisplayName, Location = location.Name }).ToArrayAsync(ct);
        var records = await db.EmployeeAttendances.AsNoTracking()
            .Where(x => x.TenantId == tenant.TenantId && x.BusinessDate == date)
            .ToDictionaryAsync(x => x.EmployeeId, ct);
        return employees.Select(employee => records.TryGetValue(employee.Id, out var attendance)
            ? new AttendanceRow(employee.Id, employee.LocationId, employee.Code, employee.DisplayName, employee.Location, date,
                attendance.Status.ToString(), attendance.CheckIn, attendance.CheckOut, attendance.BreakIn, attendance.BreakOut, attendance.Note, attendance.Version, attendance.CompletedBreakSeconds, WorkedSeconds(attendance))
            : new AttendanceRow(employee.Id, employee.LocationId, employee.Code, employee.DisplayName, employee.Location, date, null, null, null, null, null, "", null))
            .ToArray();
    }

    public async Task<AttendanceRow> SaveAsync(SaveAttendanceRequest request, CancellationToken ct)
    {
        ValidateDate(request.BusinessDate);
        if (!Enum.IsDefined(request.Status)) throw RetailTransactions.Invalid("status", "Choose a valid attendance status.");
        var note = request.Note?.Trim() ?? "";
        if (note.Length > 300) throw RetailTransactions.Invalid("note", "Notes must be 300 characters or fewer.");
        if (request.CheckIn is not null && request.CheckOut is not null && request.CheckOut <= request.CheckIn)
            throw RetailTransactions.Invalid("checkOut", "Check-out must be later than check-in.");
        if (request.BreakOut is not null && request.BreakIn is null) throw RetailTransactions.Invalid("breakIn", "Enter a break start time before its end.");
        if (request.BreakIn is not null && (request.CheckIn is null || request.BreakIn < request.CheckIn ||
            request.BreakOut is not null && request.BreakOut <= request.BreakIn ||
            request.CheckOut is not null && (request.BreakOut is null || request.BreakOut > request.CheckOut)))
            throw RetailTransactions.Invalid("breakIn", "Break times must be within the shift; end an open break before check-out.");
        var checkIn = request.Status is AttendanceStatus.Present or AttendanceStatus.HalfDay ? request.CheckIn : null;
        var checkOut = request.Status is AttendanceStatus.Present or AttendanceStatus.HalfDay ? request.CheckOut : null;

        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        await TransactionLocks.LockAsync(db, $"attendance:{tenant.TenantId}:{request.EmployeeId}:{request.BusinessDate:yyyyMMdd}", ct);
        var employee = await db.Employees.SingleOrDefaultAsync(x => x.TenantId == tenant.TenantId && x.Id == request.EmployeeId, ct)
            ?? throw new NotFoundException("Employee not found.");
        if (!employee.IsActive) throw new ConflictException("Attendance cannot be changed for an inactive employee.");

        var record = await db.EmployeeAttendances.SingleOrDefaultAsync(x => x.TenantId == tenant.TenantId && x.EmployeeId == request.EmployeeId && x.BusinessDate == request.BusinessDate, ct);
        object? before = record is null ? null : new { Status = record.Status.ToString(), record.CheckIn, record.CheckOut, record.BreakIn, record.BreakOut, record.CompletedBreakSeconds, record.Note };
        if (record is null)
        {
            record = new EmployeeAttendance { Id = Guid.NewGuid(), TenantId = tenant.TenantId, EmployeeId = employee.Id, BusinessDate = request.BusinessDate };
            db.EmployeeAttendances.Add(record);
        }
        var previousLastBreak = BreakSeconds(record.BreakIn, record.BreakOut);
        var earlierBreaks = record.CompletedBreakSeconds - previousLastBreak;
        if (earlierBreaks < 0) throw new ConflictException("Stored break totals are inconsistent; contact support before changing this shift.");
        var updatedBreakSeconds = checkIn is null ? 0 : earlierBreaks + BreakSeconds(request.BreakIn, request.BreakOut);
        if (checkIn is not null && checkOut is not null && updatedBreakSeconds > (checkOut.Value - checkIn.Value).TotalSeconds)
            throw RetailTransactions.Invalid("breakIn", "Total break time cannot exceed the shift length.");
        record.Status = request.Status;
        record.CheckIn = checkIn;
        record.CheckOut = checkOut;
        record.BreakIn = checkIn is null ? null : request.BreakIn;
        record.BreakOut = checkIn is null ? null : request.BreakOut;
        record.CompletedBreakSeconds = updatedBreakSeconds;
        record.Note = note;
        record.MarkedByUserId = tenant.UserId;
        db.AuditLogs.Add(new AuditLog
        {
            Id = Guid.NewGuid(), TenantId = tenant.TenantId, ActorUserId = tenant.UserId,
            Action = before is null ? "AttendanceMarked" : "AttendanceUpdated", EntityName = "EmployeeAttendance", EntityId = record.Id,
            OccurredAtUtc = DateTimeOffset.UtcNow,
            BeforeJson = before is null ? null : System.Text.Json.JsonSerializer.Serialize(before),
            AfterJson = System.Text.Json.JsonSerializer.Serialize(new { employee.Id, request.BusinessDate, Status = request.Status.ToString(), CheckIn = checkIn, CheckOut = checkOut, record.BreakIn, record.BreakOut, record.CompletedBreakSeconds, Note = note })
        });
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return new AttendanceRow(employee.Id, employee.LocationId, employee.Code, employee.DisplayName,
            await db.Locations.Where(x => x.TenantId == tenant.TenantId && x.Id == employee.LocationId).Select(x => x.Name).SingleAsync(ct),
            record.BusinessDate, record.Status.ToString(), record.CheckIn, record.CheckOut, record.BreakIn, record.BreakOut, record.Note, record.Version, record.CompletedBreakSeconds, WorkedSeconds(record));
    }

    private static void ValidateDate(DateOnly date)
    {
        if (date.Year < 2000 || date > DateOnly.FromDateTime(DateTime.UtcNow.AddDays(1)))
            throw RetailTransactions.Invalid("businessDate", "Choose a date between 2000 and tomorrow.");
    }

    private async Task<EmployeeResponse> LinkedEmployeeAsync(CancellationToken ct)
    {
        var result = await (from item in db.Employees.AsNoTracking()
                            join location in db.Locations.AsNoTracking() on new { item.TenantId, item.LocationId } equals new { location.TenantId, LocationId = location.Id }
                            join user in db.Users.AsNoTracking() on item.UserId equals (Guid?)user.Id
                            where item.TenantId == tenant.TenantId && item.IsActive && user.TenantId == tenant.TenantId && user.Id == tenant.UserId && user.IsActive
                            select new EmployeeResponse(item.Id, item.Code, item.DisplayName, location.Id, location.Name, item.JobTitle,
                                item.Address, item.MonthlySalary, item.JoinedOn, item.IsActive, user.Username, Array.Empty<Guid>(), item.Version)).SingleOrDefaultAsync(ct);
        return result ?? throw new NotFoundException("This sign-in is not linked to an active worker profile.");
    }

    private static AttendanceRow ToRow(EmployeeResponse employee, DateOnly date, EmployeeAttendance? record) => new(employee.Id, employee.LocationId, employee.Code,
        employee.DisplayName, employee.LocationName, date, record?.Status.ToString(), record?.CheckIn, record?.CheckOut, record?.BreakIn, record?.BreakOut, record?.Note ?? "", record?.Version, record?.CompletedBreakSeconds ?? 0, WorkedSeconds(record));
    private static int BreakSeconds(TimeOnly? start, TimeOnly? end) => start.HasValue && end.HasValue ? Math.Max(0, (int)(end.Value - start.Value).TotalSeconds) : 0;
    private static int? WorkedSeconds(EmployeeAttendance? record) => record?.CheckIn is TimeOnly start && record.CheckOut is TimeOnly end
        ? Math.Max(0, (int)(end - start).TotalSeconds - record.CompletedBreakSeconds) : null;
    private DateTime BusinessLocalNow()
    {
        var zone = TimeZoneInfo.FindSystemTimeZoneById(OperatingSystem.IsWindows() ? "India Standard Time" : "Asia/Kolkata");
        return TimeZoneInfo.ConvertTime(clock.GetUtcNow(), zone).DateTime;
    }
}
