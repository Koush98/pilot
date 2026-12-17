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
