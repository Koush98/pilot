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
    public decimal TaxableAmount { get; set; }
    public decimal CgstAmount { get; set; }
    public decimal SgstAmount { get; set; }
    public decimal IgstAmount { get; set; }
    public decimal GrandTotal { get; set; }
    public decimal PaidAmount { get; set; }
    public string? SupplierGstin { get; set; }
    public bool InputTaxCreditEligible { get; set; }
    public string? InvoiceAttachmentName { get; set; }
    public byte[]? InvoiceAttachment { get; set; }
    public Guid CreatedByUserId { get; set; }
}
