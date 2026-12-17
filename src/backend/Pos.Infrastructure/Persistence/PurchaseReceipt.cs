namespace Pos.Infrastructure.Persistence;

public sealed class PurchaseReceipt : TenantEntity
{
    public Guid ClientGeneratedId { get; set; }
    public string RequestHash { get; set; } = "";
    public Guid LocationId { get; set; }
    public Guid WarehouseId { get; set; }
    public string SupplierName { get; set; } = "";
    public string InvoiceNumber { get; set; } = "";
    public DateOnly InvoiceDate { get; set; }
    public Guid CreatedByUserId { get; set; }
}
