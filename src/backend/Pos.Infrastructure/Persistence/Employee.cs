namespace Pos.Infrastructure.Persistence;

public sealed class Employee : TenantEntity
{
    public Guid ClientGeneratedId { get; set; }
    public string RequestHash { get; set; } = "";
    public string Code { get; set; } = "";
    public string DisplayName { get; set; } = "";
    public Guid LocationId { get; set; }
    public string JobTitle { get; set; } = "";
    public string Address { get; set; } = "";
    public decimal MonthlySalary { get; set; }
    public DateOnly JoinedOn { get; set; }
    public bool IsActive { get; set; } = true;
    public Guid? UserId { get; set; }
}

public enum AttendanceStatus { Present, Absent, HalfDay, Leave, Holiday }

public sealed class EmployeeAttendance : TenantEntity
{
    public Guid EmployeeId { get; set; }
    public DateOnly BusinessDate { get; set; }
    public AttendanceStatus Status { get; set; }
    public TimeOnly? CheckIn { get; set; }
    public TimeOnly? CheckOut { get; set; }
    public TimeOnly? BreakIn { get; set; }
    public TimeOnly? BreakOut { get; set; }
    public int CompletedBreakSeconds { get; set; }
    public string Note { get; set; } = "";
    public Guid MarkedByUserId { get; set; }
}

public sealed class EmployeePaySlip : TenantEntity
{
    public Guid EmployeeId { get; set; }
    public DateOnly PeriodStart { get; set; }
    public DateOnly PeriodEnd { get; set; }
    public decimal MonthlySalary { get; set; }
    public decimal GrossPay { get; set; }
    public int PresentDays { get; set; }
    public int HalfDays { get; set; }
    public int AbsentDays { get; set; }
    public int LeaveDays { get; set; }
    public int HolidayDays { get; set; }
    public int UnmarkedDays { get; set; }
    public decimal Deduction { get; set; }
    public decimal NetPay { get; set; }
    public DateTimeOffset GeneratedAtUtc { get; set; }
}
