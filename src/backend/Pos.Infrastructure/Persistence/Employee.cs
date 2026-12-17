namespace Pos.Infrastructure.Persistence;

public sealed class Employee : TenantEntity
{
    public Guid ClientGeneratedId { get; set; }
    public string RequestHash { get; set; } = "";
    public string Code { get; set; } = "";
    public string DisplayName { get; set; } = "";
    public Guid LocationId { get; set; }
    public string JobTitle { get; set; } = "";
    public DateOnly JoinedOn { get; set; }
    public bool IsActive { get; set; } = true;
}

public enum AttendanceStatus { Present, Absent, HalfDay, Leave, Holiday }

public sealed class EmployeeAttendance : TenantEntity
{
    public Guid EmployeeId { get; set; }
    public DateOnly BusinessDate { get; set; }
    public AttendanceStatus Status { get; set; }
    public TimeOnly? CheckIn { get; set; }
    public TimeOnly? CheckOut { get; set; }
    public string Note { get; set; } = "";
    public Guid MarkedByUserId { get; set; }
}
