using Microsoft.EntityFrameworkCore;
using Pos.Application.Common;
using Pos.Application.Retail;
using Pos.Domain.Inventory;
using Pos.Domain.Common;
using Pos.Infrastructure.Persistence;

namespace Pos.Application.Inventory;

public sealed record PurchaseReceiptLineRequest(Guid ProductId, decimal Quantity, decimal UnitCost);
public sealed record PurchaseReceiptLineResponse(Guid ProductId, string ProductName, decimal Quantity, decimal UnitCost);
public sealed record PurchaseReturnLineRequest(Guid ProductId, decimal Quantity);
public sealed record PurchaseReturnRequest(Guid ClientGeneratedId, Guid PurchaseReceiptId, string Reason, PurchaseReturnLineRequest[] Lines, decimal TaxableAmount, decimal CgstAmount, decimal SgstAmount, decimal IgstAmount);
public sealed record PurchaseReturnResponse(Guid Id, Guid PurchaseReceiptId, decimal TaxableAmount, decimal CgstAmount, decimal SgstAmount, decimal IgstAmount, decimal Total, string Reason, DateTimeOffset CreatedAtUtc, bool IdempotentReplay, PurchaseReturnLineRequest[] Lines);
public sealed record PurchaseReturnLineSummary(Guid ProductId, decimal Quantity);
public sealed record PurchaseReturnAuditPayload(Guid PurchaseReceiptId, string RequestHash, string Reason, PurchaseReturnLineRequest[] Lines, decimal TaxableAmount, decimal CgstAmount, decimal SgstAmount, decimal IgstAmount, decimal Total);
public sealed record PurchaseReceiptRequest(Guid ClientGeneratedId, Guid LocationId, Guid WarehouseId, string SupplierName, string InvoiceNumber, DateOnly InvoiceDate, PurchaseReceiptLineRequest[] Lines, string? SupplierGstin = null, decimal TaxableAmount = 0, decimal CgstAmount = 0, decimal SgstAmount = 0, decimal IgstAmount = 0, decimal PaidAmount = 0, bool InputTaxCreditEligible = true, string PaidMethod = "Cash", string? InvoiceAttachmentName = null, string? InvoiceAttachmentBase64 = null);
public sealed record PurchaseReceiptResponse(Guid Id, Guid ClientGeneratedId, Guid LocationId, Guid WarehouseId, string SupplierName, string InvoiceNumber, DateOnly InvoiceDate, DateTimeOffset CreatedAtUtc, bool IdempotentReplay, PurchaseReceiptLineResponse[] Lines, decimal TaxableAmount, decimal CgstAmount, decimal SgstAmount, decimal IgstAmount, decimal GrandTotal, decimal PaidAmount, string? SupplierGstin, bool InputTaxCreditEligible, decimal ReturnedAmount, PurchaseReturnLineSummary[] ReturnedLines, PurchaseReturnResponse[] Returns);
public sealed record PurchaseReceiptSummary(Guid Id, Guid LocationId, string SupplierName, string InvoiceNumber, DateOnly InvoiceDate, DateTimeOffset CreatedAtUtc, decimal TaxableAmount, decimal CgstAmount, decimal SgstAmount, decimal IgstAmount, decimal GrandTotal, decimal PaidAmount, string? SupplierGstin, bool InputTaxCreditEligible, string? InvoiceAttachmentName, decimal ReturnedAmount);

public sealed class PurchaseReceiptService(CommerceDbContext db, ITenantContext tenant)
{
    public async Task<PurchaseReceiptSummary[]> ListAsync(CancellationToken ct, DateOnly? from = null, DateOnly? to = null, string? supplier = null, Guid? categoryId = null, string? brand = null, string? unit = null, Guid? locationId = null)
    {
        var products = db.Products.AsNoTracking().Where(p => p.TenantId == tenant.TenantId);
        if (categoryId.HasValue) products = products.Where(p => p.CategoryId == categoryId.Value);
        if (!string.IsNullOrWhiteSpace(brand)) { var selectedBrand = brand.Trim().ToLowerInvariant(); products = products.Where(p => p.Brand.ToLower() == selectedBrand); }
        if (!string.IsNullOrWhiteSpace(unit)) { var selectedUnit = unit.Trim().ToLowerInvariant(); products = products.Where(p => p.UnitOfMeasure.ToLower() == selectedUnit); }
        var filterItems = categoryId.HasValue || !string.IsNullOrWhiteSpace(brand) || !string.IsNullOrWhiteSpace(unit);
        return await db.PurchaseReceipts.AsNoTracking()
        .Where(r => r.TenantId == tenant.TenantId)
        .Where(r => locationId == null || r.LocationId == locationId)
        .Where(r => from == null || r.InvoiceDate >= from)
        .Where(r => to == null || r.InvoiceDate <= to)
        .Where(r => string.IsNullOrWhiteSpace(supplier) || r.SupplierName.ToLower().Contains(supplier!.Trim().ToLower()))
        .Where(r => !filterItems || db.InventoryTransactions.Any(t => t.TenantId == tenant.TenantId && t.SourceDocumentType == "PurchaseReceipt" && t.SourceDocumentId == r.Id && products.Any(p => p.Id == t.ProductId)))
        .OrderByDescending(r => r.InvoiceDate).ThenByDescending(r => r.CreatedAtUtc).ThenByDescending(r => r.Id).Take(500)
        .Select(r => new PurchaseReceiptSummary(r.Id, r.LocationId, r.SupplierName, r.InvoiceNumber, r.InvoiceDate, r.CreatedAtUtc, r.TaxableAmount, r.CgstAmount, r.SgstAmount, r.IgstAmount, r.GrandTotal, r.PaidAmount, r.SupplierGstin, r.InputTaxCreditEligible, r.InvoiceAttachmentName, db.SupplierPayments.Where(p => p.TenantId == tenant.TenantId && p.PurchaseReceiptId == r.Id && p.Method == "CreditNote").Sum(p => (decimal?)-p.Amount) ?? 0)).ToArrayAsync(ct);
    }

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

    public async Task<PurchaseReturnResponse> ReturnAsync(PurchaseReturnRequest request, CancellationToken ct)
    {
        var reason = request.Reason?.Trim() ?? "";
        if (request.ClientGeneratedId == Guid.Empty || request.PurchaseReceiptId == Guid.Empty || reason.Length is < 3 or > 150 ||
            request.Lines is null || request.Lines.Length is < 1 or > 100 ||
            request.Lines.Any(x => x is null || x.ProductId == Guid.Empty || x.Quantity <= 0 || x.Quantity > 999999999999999.999m || x.Quantity != decimal.Round(x.Quantity, 3)) ||
            request.Lines.Select(x => x.ProductId).Distinct().Count() != request.Lines.Length || request.TaxableAmount < 0 || request.CgstAmount < 0 || request.SgstAmount < 0 || request.IgstAmount < 0 || request.TaxableAmount != decimal.Round(request.TaxableAmount, 2) || request.CgstAmount != decimal.Round(request.CgstAmount, 2) || request.SgstAmount != decimal.Round(request.SgstAmount, 2) || request.IgstAmount != decimal.Round(request.IgstAmount, 2) || (request.IgstAmount > 0 && request.CgstAmount + request.SgstAmount > 0))
            throw RetailTransactions.Invalid("purchaseReturn", "Provide a reason (3–150 characters) and 1–100 unique invoice items with valid return quantities.");
        RetailTransactions.Money(request.TaxableAmount); RetailTransactions.Money(request.CgstAmount);
        RetailTransactions.Money(request.SgstAmount); RetailTransactions.Money(request.IgstAmount);
        var ordered = request.Lines.OrderBy(x => x.ProductId).ToArray();
        var hash = RetailTransactions.Hash(new { request.PurchaseReceiptId, Reason = reason, Lines = ordered, request.TaxableAmount, request.CgstAmount, request.SgstAmount, request.IgstAmount });
        var result = await RetailTransactions.RunAsync(db, async token =>
        {
            await TransactionLocks.LockAsync(db, $"purchase-return-command:{tenant.TenantId}:{request.ClientGeneratedId}", token);
            var priorCommand = await db.SupplierPayments.SingleOrDefaultAsync(x => x.TenantId == tenant.TenantId && x.ClientGeneratedId == request.ClientGeneratedId, token);
            if (priorCommand is not null)
            {
                if (priorCommand.Method != "CreditNote" || priorCommand.PurchaseReceiptId != request.PurchaseReceiptId)
                    throw new ConflictException("Return command ID was already used for another operation.");
                var priorAudit = await db.AuditLogs.AsNoTracking().SingleOrDefaultAsync(x => x.TenantId == tenant.TenantId && x.EntityName == "PurchaseReturn" && x.EntityId == priorCommand.Id, token);
                if (priorAudit?.AfterJson?.Contains(hash, StringComparison.Ordinal) != true)
                    throw new ConflictException("Return command ID was already used with different return details.");
                return (priorCommand.Id, Replay: true);
            }
            await TransactionLocks.LockAsync(db, $"purchase-return:{tenant.TenantId}:{request.PurchaseReceiptId}", token);
            var purchase = await db.PurchaseReceipts.SingleOrDefaultAsync(x => x.TenantId == tenant.TenantId && x.Id == request.PurchaseReceiptId, token)
                ?? throw new NotFoundException("Original purchase invoice was not found.");
            var originalLines = await db.InventoryTransactions.AsNoTracking()
                .Where(x => x.TenantId == tenant.TenantId && x.SourceDocumentType == "PurchaseReceipt" && x.SourceDocumentId == purchase.Id)
                .ToArrayAsync(token);
            var previouslyReturned = await db.InventoryTransactions.AsNoTracking()
                .Where(x => x.TenantId == tenant.TenantId && x.SourceDocumentId == purchase.Id && x.SourceDocumentType != null && x.SourceDocumentType.StartsWith("PurchaseReturn:"))
                .GroupBy(x => x.ProductId).Select(g => new { ProductId = g.Key, Quantity = -g.Sum(x => x.QuantityDelta) })
                .ToDictionaryAsync(x => x.ProductId, x => x.Quantity, token);
            var returnSources = await db.InventoryTransactions.AsNoTracking().Where(x => x.TenantId == tenant.TenantId && x.SourceDocumentId == purchase.Id && x.SourceDocumentType != null && x.SourceDocumentType.StartsWith("PurchaseReturn:")).Select(x => x.SourceDocumentType!).Distinct().ToArrayAsync(token);
            var priorReturnIds = returnSources.Select(x => Guid.ParseExact(x["PurchaseReturn:".Length..], "N")).ToArray();
            var priorReturnAudits = await db.AuditLogs.AsNoTracking().Where(x => x.TenantId == tenant.TenantId && x.EntityName == "PurchaseReturn" && priorReturnIds.Contains(x.EntityId)).ToArrayAsync(token);
            var priorAmounts = priorReturnAudits.Select(x => System.Text.Json.JsonSerializer.Deserialize<PurchaseReturnAuditPayload>(x.AfterJson ?? "{}")!).ToArray();
            var returnedTaxable = priorAmounts.Sum(x => x.TaxableAmount); var returnedCgst = priorAmounts.Sum(x => x.CgstAmount);
            var returnedSgst = priorAmounts.Sum(x => x.SgstAmount); var returnedIgst = priorAmounts.Sum(x => x.IgstAmount);
            foreach (var line in ordered)
            {
                var original = originalLines.SingleOrDefault(x => x.ProductId == line.ProductId)
                    ?? throw new ConflictException("A selected item does not belong to the original purchase invoice.");
                if (previouslyReturned.GetValueOrDefault(line.ProductId) + line.Quantity > original.QuantityDelta)
                    throw new ConflictException("Return quantity exceeds the remaining quantity on this invoice.");
                if (await db.LiquorProducts.AnyAsync(x => x.TenantId == tenant.TenantId && x.ProductId == line.ProductId, token))
                    throw new ConflictException("Liquor returns must use the dedicated liquor stock workflow.");
                await TransactionLocks.StockAsync(db, tenant.TenantId, purchase.WarehouseId, line.ProductId, token);
                var available = await db.InventoryTransactions.Where(x => x.TenantId == tenant.TenantId && x.WarehouseId == purchase.WarehouseId && x.ProductId == line.ProductId).SumAsync(x => x.QuantityDelta, token);
                if (available < line.Quantity) throw new ConflictException("Not enough stock remains in the receiving warehouse to return this quantity.");
            }
            var taxable = Money.Round(request.TaxableAmount); var cgst = Money.Round(request.CgstAmount);
            var sgst = Money.Round(request.SgstAmount); var igst = Money.Round(request.IgstAmount);
            if (taxable > purchase.TaxableAmount - returnedTaxable || cgst > purchase.CgstAmount - returnedCgst ||
                sgst > purchase.SgstAmount - returnedSgst || igst > purchase.IgstAmount - returnedIgst)
                throw new ConflictException("Credit note tax amounts exceed the unreturned amounts on the original invoice.");
            var total = Money.Round(taxable + cgst + sgst + igst);
            if (total <= 0) throw new ConflictException("The calculated supplier credit is zero; this invoice requires manual review.");
            var now = DateTimeOffset.UtcNow; var returnId = Guid.NewGuid();
            foreach (var line in ordered)
            {
                var original = originalLines.Single(x => x.ProductId == line.ProductId);
                db.InventoryTransactions.Add(new Pos.Infrastructure.Persistence.InventoryTransaction { Id = Guid.NewGuid(), TenantId = tenant.TenantId, LocationId = purchase.LocationId,
                    WarehouseId = purchase.WarehouseId, ProductId = line.ProductId, Type = InventoryTransactionType.PurchaseReturn,
                    QuantityDelta = -line.Quantity, UnitCost = original.UnitCost, SourceDocumentType = $"PurchaseReturn:{returnId:N}",
                    SourceDocumentId = purchase.Id, OccurredAtUtc = now, CreatedByUserId = tenant.UserId });
            }
            db.SupplierPayments.Add(new SupplierPayment { Id = returnId, TenantId = tenant.TenantId, ClientGeneratedId = request.ClientGeneratedId,
                PurchaseReceiptId = purchase.Id, SupplierName = purchase.SupplierName, Amount = -total, Method = "CreditNote",
                Reference = reason, PaidAtUtc = now, CreatedByUserId = tenant.UserId });
            RetailTransactions.Audit(db, tenant, "PurchaseReturned", "PurchaseReturn", returnId, Guid.Empty,
                new { request.PurchaseReceiptId, RequestHash = hash, Reason = reason, Lines = ordered, TaxableAmount = taxable, CgstAmount = cgst, SgstAmount = sgst, IgstAmount = igst, Total = total });
            return (returnId, Replay: false);
        }, ct);
        var audit = await db.AuditLogs.AsNoTracking().SingleAsync(x => x.TenantId == tenant.TenantId && x.EntityName == "PurchaseReturn" && x.EntityId == result.Item1, ct);
        using var doc = System.Text.Json.JsonDocument.Parse(audit.AfterJson ?? "{}");
        var root = doc.RootElement;
        var linesResult = System.Text.Json.JsonSerializer.Deserialize<PurchaseReturnLineRequest[]>(root.GetProperty("Lines").GetRawText()) ?? [];
        return new(result.Item1, root.GetProperty("PurchaseReceiptId").GetGuid(), root.GetProperty("TaxableAmount").GetDecimal(),
            root.GetProperty("CgstAmount").GetDecimal(), root.GetProperty("SgstAmount").GetDecimal(), root.GetProperty("IgstAmount").GetDecimal(),
            root.GetProperty("Total").GetDecimal(), root.GetProperty("Reason").GetString() ?? "", audit.OccurredAtUtc, result.Replay, linesResult);
    }

    public async Task<PurchaseReceiptResponse> GetAsync(Guid id, bool replay, CancellationToken ct)
    {
        var r = await db.PurchaseReceipts.AsNoTracking().SingleOrDefaultAsync(x => x.TenantId == tenant.TenantId && x.Id == id, ct) ?? throw new NotFoundException("Purchase receipt not found.");
        var lines = await (from movement in db.InventoryTransactions.AsNoTracking()
            join product in db.Products.AsNoTracking() on new { movement.TenantId, movement.ProductId } equals new { product.TenantId, ProductId = product.Id }
            where movement.TenantId == tenant.TenantId && movement.SourceDocumentType == "PurchaseReceipt" && movement.SourceDocumentId == id
            orderby product.Name
            select new PurchaseReceiptLineResponse(movement.ProductId, product.Name, movement.QuantityDelta, movement.UnitCost ?? 0)).ToArrayAsync(ct);
        var returnSources = await db.InventoryTransactions.AsNoTracking().Where(x => x.TenantId == tenant.TenantId && x.SourceDocumentId == id && x.SourceDocumentType != null && x.SourceDocumentType.StartsWith("PurchaseReturn:")).Select(x => x.SourceDocumentType!).Distinct().ToArrayAsync(ct);
        var returnIds = returnSources.Select(x => Guid.ParseExact(x["PurchaseReturn:".Length..], "N")).Distinct().ToArray();
        var returnAudits = await db.AuditLogs.AsNoTracking().Where(x => x.TenantId == tenant.TenantId && x.EntityName == "PurchaseReturn" && returnIds.Contains(x.EntityId)).OrderByDescending(x => x.OccurredAtUtc).ToArrayAsync(ct);
        var returns = returnAudits.Select(a =>
        {
            var payload = System.Text.Json.JsonSerializer.Deserialize<PurchaseReturnAuditPayload>(a.AfterJson ?? "{}")!;
            return new PurchaseReturnResponse(a.EntityId, payload.PurchaseReceiptId, payload.TaxableAmount, payload.CgstAmount, payload.SgstAmount, payload.IgstAmount, payload.Total, payload.Reason, a.OccurredAtUtc, false, payload.Lines);
        }).ToArray();
        var returnedLines = await db.InventoryTransactions.AsNoTracking().Where(x => x.TenantId == tenant.TenantId && x.SourceDocumentId == id && x.SourceDocumentType != null && x.SourceDocumentType.StartsWith("PurchaseReturn:")).GroupBy(x => x.ProductId).Select(g => new PurchaseReturnLineSummary(g.Key, -g.Sum(x => x.QuantityDelta))).ToArrayAsync(ct);
        var returnedAmount = await db.SupplierPayments.AsNoTracking().Where(x => x.TenantId == tenant.TenantId && x.PurchaseReceiptId == id && x.Method == "CreditNote").SumAsync(x => (decimal?)-x.Amount, ct) ?? 0;
        return new(r.Id, r.ClientGeneratedId, r.LocationId, r.WarehouseId, r.SupplierName, r.InvoiceNumber, r.InvoiceDate, r.CreatedAtUtc, replay, lines, r.TaxableAmount, r.CgstAmount, r.SgstAmount, r.IgstAmount, r.GrandTotal, r.PaidAmount, r.SupplierGstin, r.InputTaxCreditEligible, returnedAmount, returnedLines, returns);
    }

    public async Task<(string Name, byte[] Content)> GetInvoiceAttachmentAsync(Guid id, CancellationToken ct)
    {
        var receipt = await db.PurchaseReceipts.AsNoTracking().Where(x => x.TenantId == tenant.TenantId && x.Id == id && x.InvoiceAttachment != null).Select(x => new { x.InvoiceAttachmentName, x.InvoiceAttachment }).SingleOrDefaultAsync(ct)
            ?? throw new NotFoundException("No PDF invoice is attached to this purchase.");
        return (receipt.InvoiceAttachmentName ?? "supplier-invoice.pdf", receipt.InvoiceAttachment!);
    }
}
