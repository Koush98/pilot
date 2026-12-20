using Microsoft.EntityFrameworkCore;
using Pos.Application.Common;
using Pos.Application.Retail;
using Pos.Domain.Inventory;
using Pos.Domain.Common;
using Pos.Infrastructure.Persistence;

namespace Pos.Application.Inventory;

public sealed record PurchaseReceiptLineRequest(Guid ProductId, decimal Quantity, decimal UnitCost);
public sealed record PurchaseReceiptRequest(Guid ClientGeneratedId, Guid LocationId, Guid WarehouseId, string SupplierName, string InvoiceNumber, DateOnly InvoiceDate, PurchaseReceiptLineRequest[] Lines, string? SupplierGstin = null, decimal TaxableAmount = 0, decimal CgstAmount = 0, decimal SgstAmount = 0, decimal IgstAmount = 0, decimal PaidAmount = 0, bool InputTaxCreditEligible = true, string PaidMethod = "Cash", string? InvoiceAttachmentName = null, string? InvoiceAttachmentBase64 = null);
public sealed record PurchaseReceiptResponse(Guid Id, Guid ClientGeneratedId, Guid LocationId, Guid WarehouseId, string SupplierName, string InvoiceNumber, DateOnly InvoiceDate, DateTimeOffset CreatedAtUtc, bool IdempotentReplay, PurchaseReceiptLineRequest[] Lines, decimal TaxableAmount, decimal CgstAmount, decimal SgstAmount, decimal IgstAmount, decimal GrandTotal, decimal PaidAmount, string? SupplierGstin, bool InputTaxCreditEligible);
public sealed record PurchaseReceiptSummary(Guid Id, string SupplierName, string InvoiceNumber, DateOnly InvoiceDate, DateTimeOffset CreatedAtUtc, decimal TaxableAmount, decimal CgstAmount, decimal SgstAmount, decimal IgstAmount, decimal GrandTotal, decimal PaidAmount, string? SupplierGstin, bool InputTaxCreditEligible, string? InvoiceAttachmentName);

public sealed class PurchaseReceiptService(CommerceDbContext db, ITenantContext tenant)
{
    public async Task<PurchaseReceiptSummary[]> ListAsync(CancellationToken ct, DateOnly? from = null, DateOnly? to = null, string? supplier = null) => await db.PurchaseReceipts.AsNoTracking()
        .Where(r => r.TenantId == tenant.TenantId)
        .Where(r => from == null || r.InvoiceDate >= from)
        .Where(r => to == null || r.InvoiceDate <= to)
        .Where(r => string.IsNullOrWhiteSpace(supplier) || r.SupplierName.ToLower().Contains(supplier!.Trim().ToLower()))
        .OrderByDescending(r => r.InvoiceDate).ThenByDescending(r => r.CreatedAtUtc).ThenByDescending(r => r.Id).Take(500)
        .Select(r => new PurchaseReceiptSummary(r.Id, r.SupplierName, r.InvoiceNumber, r.InvoiceDate, r.CreatedAtUtc, r.TaxableAmount, r.CgstAmount, r.SgstAmount, r.IgstAmount, r.GrandTotal, r.PaidAmount, r.SupplierGstin, r.InputTaxCreditEligible, r.InvoiceAttachmentName)).ToArrayAsync(ct);

    public async Task<PurchaseReceiptResponse> RecordAsync(PurchaseReceiptRequest r, CancellationToken ct)
    {
        byte[]? attachment = null;
        string? attachmentName = null;
        if (!string.IsNullOrWhiteSpace(r.InvoiceAttachmentName) || !string.IsNullOrWhiteSpace(r.InvoiceAttachmentBase64))
        {
            try
            {
                attachmentName = Path.GetFileName((r.InvoiceAttachmentName ?? "").Replace('\\', '/'));
                attachment = Convert.FromBase64String(r.InvoiceAttachmentBase64 ?? "");
            }
            catch (FormatException) { throw RetailTransactions.Invalid("invoiceAttachment", "The PDF attachment could not be read."); }
            if (attachmentName.Length is < 5 or > 255 || !attachmentName.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase) || attachment.Length is < 5 or > 2 * 1024 * 1024 || !attachment.AsSpan(0, 5).SequenceEqual("%PDF-"u8))
                throw RetailTransactions.Invalid("invoiceAttachment", "Attach a valid PDF invoice no larger than 2 MB.");
        }
        if (r.ClientGeneratedId == Guid.Empty || r.LocationId == Guid.Empty || r.WarehouseId == Guid.Empty || r.InvoiceDate == default ||
            string.IsNullOrWhiteSpace(r.SupplierName) || r.SupplierName.Trim().Length > 160 || string.IsNullOrWhiteSpace(r.InvoiceNumber) || r.InvoiceNumber.Trim().Length > 100 ||
            r.Lines is null || r.Lines.Length is < 1 or > 100 || r.Lines.Any(l => l is null || l.ProductId == Guid.Empty || l.Quantity <= 0 || l.Quantity > 999999999999999.999m || l.Quantity != decimal.Round(l.Quantity, 3) || l.UnitCost < 0 || l.UnitCost > 9999999999999999.99m || l.UnitCost != decimal.Round(l.UnitCost, 2)) || r.TaxableAmount < 0 || r.CgstAmount < 0 || r.SgstAmount < 0 || r.IgstAmount < 0 || r.PaidAmount < 0 || r.PaidAmount != decimal.Round(r.PaidAmount, 2) || r.TaxableAmount != decimal.Round(r.TaxableAmount, 2) || r.CgstAmount != decimal.Round(r.CgstAmount, 2) || r.SgstAmount != decimal.Round(r.SgstAmount, 2) || r.IgstAmount != decimal.Round(r.IgstAmount, 2) || (r.CgstAmount > 0 && r.IgstAmount > 0) || (r.SgstAmount > 0 && r.IgstAmount > 0) || (r.SupplierGstin?.Length > 15) || (!string.IsNullOrWhiteSpace(r.SupplierGstin) && !System.Text.RegularExpressions.Regex.IsMatch(r.SupplierGstin.Trim().ToUpperInvariant(), @"^\d{2}[A-Z0-9]{13}$")) || r.PaidMethod is not ("Cash" or "UPI" or "Bank" or "Card") ||
            r.Lines.Select(l => l.ProductId).Distinct().Count() != r.Lines.Length)
            throw RetailTransactions.Invalid("purchase", "Enter supplier, invoice, date and 1–100 unique products with valid quantities and unit costs.");
        var orderedLines = r.Lines.OrderBy(l => l.ProductId).ToArray();
        var hash = attachment is null
            ? RetailTransactions.Hash(new { r.ClientGeneratedId, r.LocationId, r.WarehouseId, r.SupplierName, r.InvoiceNumber, r.InvoiceDate, Lines = orderedLines, r.SupplierGstin, r.TaxableAmount, r.CgstAmount, r.SgstAmount, r.IgstAmount, r.PaidAmount, r.InputTaxCreditEligible, r.PaidMethod })
            : RetailTransactions.Hash(new { r.ClientGeneratedId, r.LocationId, r.WarehouseId, r.SupplierName, r.InvoiceNumber, r.InvoiceDate, Lines = orderedLines, r.SupplierGstin, r.TaxableAmount, r.CgstAmount, r.SgstAmount, r.IgstAmount, r.PaidAmount, r.InputTaxCreditEligible, r.PaidMethod, InvoiceAttachmentName = attachmentName, InvoiceAttachmentBase64 = r.InvoiceAttachmentBase64 });
        var result = await RetailTransactions.RunAsync(db, async token =>
        {
            await TransactionLocks.LockAsync(db, $"purchase-command:{tenant.TenantId}:{r.ClientGeneratedId}", token);
            var existing = await db.PurchaseReceipts.SingleOrDefaultAsync(x => x.TenantId == tenant.TenantId && x.ClientGeneratedId == r.ClientGeneratedId, token);
            if (existing is not null)
            {
                if (existing.RequestHash != hash) throw new ConflictException("Command UUID was used with another purchase.");
                return (existing.Id, Replay: true);
            }
            var supplierKey = r.SupplierName.Trim().ToUpperInvariant();
            var invoiceKey = r.InvoiceNumber.Trim().ToUpperInvariant();
            await TransactionLocks.LockAsync(db, $"purchase-invoice:{tenant.TenantId}:{supplierKey}:{invoiceKey}", token);
            var duplicateInvoice = await db.PurchaseReceipts.AsNoTracking().AnyAsync(x =>
                x.TenantId == tenant.TenantId &&
                x.SupplierName.ToUpper() == supplierKey &&
                x.InvoiceNumber.ToUpper() == invoiceKey, token);
            if (duplicateInvoice)
                throw new ConflictException("This supplier invoice number has already been recorded. Open the existing purchase instead of receiving it again.");

            var warehouse = await db.Warehouses.AsNoTracking().SingleOrDefaultAsync(w => w.TenantId == tenant.TenantId && w.Id == r.WarehouseId, token) ?? throw new NotFoundException("Warehouse not found.");
            if (warehouse.LocationId != r.LocationId) throw new ForbiddenException("Warehouse does not belong to the requested location.");
            var ids = r.Lines.Select(x => x.ProductId).ToArray();
            var products = await db.Products.AsNoTracking().Where(p => p.TenantId == tenant.TenantId && ids.Contains(p.Id) && p.IsActive && p.IsStockTracked).CountAsync(token);
            if (products != ids.Length) throw new NotFoundException("All products must be active stock-tracked products in this shop.");
            foreach (var id in ids.Order()) await TransactionLocks.StockAsync(db, tenant.TenantId, r.WarehouseId, id, token);
            foreach (var id in ids.Order()) await TransactionLocks.LockAsync(db, $"liquor-product:{tenant.TenantId}:{id}", token);
            var liquorIds = await db.LiquorProducts.Where(p => p.TenantId == tenant.TenantId && ids.Contains(p.ProductId)).Select(p => p.ProductId).ToArrayAsync(token);
            if (liquorIds.Length != 0) throw new ConflictException("Use the liquor stock receipt workflow for liquor products.");
            var now = DateTimeOffset.UtcNow;
            var taxable = r.TaxableAmount == 0 ? Money.Round(r.Lines.Sum(x => x.Quantity * x.UnitCost)) : Money.Round(r.TaxableAmount);
            var cgst = Money.Round(r.CgstAmount); var sgst = Money.Round(r.SgstAmount); var igst = Money.Round(r.IgstAmount);
            var grandTotal = Money.Round(taxable + cgst + sgst + igst);
            if (r.PaidAmount > grandTotal) throw RetailTransactions.Invalid("paidAmount", "Paid amount cannot exceed the purchase invoice total.");
            var receipt = new PurchaseReceipt { Id = Guid.NewGuid(), TenantId = tenant.TenantId, ClientGeneratedId = r.ClientGeneratedId, RequestHash = hash, LocationId = r.LocationId, WarehouseId = r.WarehouseId, SupplierName = r.SupplierName.Trim(), InvoiceNumber = r.InvoiceNumber.Trim(), InvoiceDate = r.InvoiceDate, TaxableAmount = taxable, CgstAmount = cgst, SgstAmount = sgst, IgstAmount = igst, GrandTotal = grandTotal, PaidAmount = Money.Round(r.PaidAmount), SupplierGstin = string.IsNullOrWhiteSpace(r.SupplierGstin) ? null : r.SupplierGstin.Trim().ToUpperInvariant(), InputTaxCreditEligible = r.InputTaxCreditEligible, InvoiceAttachmentName = attachmentName, InvoiceAttachment = attachment, CreatedAtUtc = now, CreatedByUserId = tenant.UserId };
            db.PurchaseReceipts.Add(receipt);
            if (receipt.PaidAmount > 0) db.SupplierPayments.Add(new SupplierPayment { Id = Guid.NewGuid(), TenantId = tenant.TenantId, ClientGeneratedId = r.ClientGeneratedId, PurchaseReceiptId = receipt.Id, SupplierName = receipt.SupplierName, Amount = receipt.PaidAmount, Method = r.PaidMethod, Reference = "Paid with invoice", PaidAtUtc = now, CreatedByUserId = tenant.UserId });
            foreach (var line in r.Lines)
                db.InventoryTransactions.Add(new Pos.Infrastructure.Persistence.InventoryTransaction { Id = Guid.NewGuid(), TenantId = tenant.TenantId, LocationId = r.LocationId, WarehouseId = r.WarehouseId, ProductId = line.ProductId, Type = InventoryTransactionType.PurchaseReceipt, QuantityDelta = line.Quantity, UnitCost = line.UnitCost, SourceDocumentType = "PurchaseReceipt", SourceDocumentId = receipt.Id, OccurredAtUtc = now, CreatedByUserId = tenant.UserId });
            RetailTransactions.Audit(db, tenant, "PurchaseReceived", "PurchaseReceipt", receipt.Id, Guid.Empty, new { receipt.Id, receipt.SupplierName, receipt.InvoiceNumber, receipt.InvoiceDate, r.Lines });
            return (receipt.Id, Replay: false);
        }, ct, ex => ex is DbUpdateException { InnerException: Npgsql.PostgresException { SqlState: "23505", ConstraintName: "IX_purchase_receipts_TenantId_ClientGeneratedId" } });
        return await GetAsync(result.Id, result.Replay, ct);
    }

    public async Task<PurchaseReceiptResponse> GetAsync(Guid id, bool replay, CancellationToken ct)
    {
        var r = await db.PurchaseReceipts.AsNoTracking().SingleOrDefaultAsync(x => x.TenantId == tenant.TenantId && x.Id == id, ct) ?? throw new NotFoundException("Purchase receipt not found.");
        var lines = await db.InventoryTransactions.AsNoTracking().Where(x => x.TenantId == tenant.TenantId && x.SourceDocumentType == "PurchaseReceipt" && x.SourceDocumentId == id).OrderBy(x => x.ProductId).Select(x => new PurchaseReceiptLineRequest(x.ProductId, x.QuantityDelta, x.UnitCost ?? 0)).ToArrayAsync(ct);
        return new(r.Id, r.ClientGeneratedId, r.LocationId, r.WarehouseId, r.SupplierName, r.InvoiceNumber, r.InvoiceDate, r.CreatedAtUtc, replay, lines, r.TaxableAmount, r.CgstAmount, r.SgstAmount, r.IgstAmount, r.GrandTotal, r.PaidAmount, r.SupplierGstin, r.InputTaxCreditEligible);
    }

    public async Task<(string Name, byte[] Content)> GetInvoiceAttachmentAsync(Guid id, CancellationToken ct)
    {
        var receipt = await db.PurchaseReceipts.AsNoTracking().Where(x => x.TenantId == tenant.TenantId && x.Id == id && x.InvoiceAttachment != null).Select(x => new { x.InvoiceAttachmentName, x.InvoiceAttachment }).SingleOrDefaultAsync(ct)
            ?? throw new NotFoundException("No PDF invoice is attached to this purchase.");
        return (receipt.InvoiceAttachmentName ?? "supplier-invoice.pdf", receipt.InvoiceAttachment!);
    }
}
