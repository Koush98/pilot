using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Pos.Application.Common;
using Pos.Infrastructure.Persistence;

namespace Pos.Application.Customers;

public sealed record SupplierResponse(Guid Id, string Name, string CompanyName, string? Phone, string Address, decimal OpeningBalance, decimal Outstanding, bool IsActive = true);
public sealed record CreateSupplierRequest(string Name, string CompanyName, string? Phone, string Address, decimal OpeningBalance = 0, string OpeningBalanceDirection = "Credit");
public sealed record UpdateSupplierRequest(string Name, string CompanyName, string? Phone, string Address, decimal OpeningDebit = 0);
public sealed record SupplierStatementEntry(DateOnly Date, string Type, string Reference, string Description, decimal Increase, decimal Decrease, decimal Balance);
public sealed record SupplierStatementResponse(Guid? SupplierId, string SupplierName, DateOnly From, DateOnly To, decimal OpeningBalance, decimal ClosingBalance, SupplierStatementEntry[] Entries);
public sealed record PurchaseReturnReportLine(Guid ProductId, string ProductName, string Sku, decimal Quantity);
public sealed record PurchaseReturnReportEntry(Guid Id, Guid PurchaseReceiptId, string SupplierName, string InvoiceNumber, DateOnly InvoiceDate, DateTimeOffset ReturnedAtUtc, string Reason, decimal TaxableAmount, decimal CgstAmount, decimal SgstAmount, decimal IgstAmount, decimal Total, PurchaseReturnReportLine[] Lines);

public sealed class SupplierService(CommerceDbContext db, ITenantContext tenant)
{
    public async Task<SupplierResponse[]> ListAsync(CancellationToken ct)
    {
        var suppliers = await db.Suppliers.AsNoTracking().Where(s => s.TenantId == tenant.TenantId && s.IsActive).OrderBy(s => s.Name).ToArrayAsync(ct);
        var balances = await db.PurchaseReceipts.AsNoTracking().Where(p => p.TenantId == tenant.TenantId)
            .GroupBy(p => p.SupplierName.ToLower())
            .Select(g => new { Name = g.Key, Balance = g.Sum(p => p.GrandTotal - p.PaidAmount) })
            .ToDictionaryAsync(x => x.Name, x => x.Balance, ct);
        var credits = await db.SupplierPayments.AsNoTracking().Where(p => p.TenantId == tenant.TenantId && p.Method == "CreditNote")
            .GroupBy(p => p.SupplierName.ToLower()).Select(g => new { Name = g.Key, Amount = g.Sum(p => p.Amount) })
            .ToDictionaryAsync(x => x.Name, x => x.Amount, ct);
        var openingPayments = await db.SupplierPayments.AsNoTracking().Where(p => p.TenantId == tenant.TenantId && p.PurchaseReceiptId == null && p.Method != "CreditNote")
            .GroupBy(p => p.SupplierName.ToLower()).Select(g => new { Name = g.Key, Amount = g.Sum(p => p.Amount) })
            .ToDictionaryAsync(x => x.Name, x => x.Amount, ct);
        return suppliers.Select(s => new SupplierResponse(s.Id, s.Name, s.CompanyName, s.Phone, s.Address, s.OpeningBalance,
            s.OpeningBalance + balances.GetValueOrDefault(s.Name.ToLower()) + credits.GetValueOrDefault(s.Name.ToLower()) - openingPayments.GetValueOrDefault(s.Name.ToLower()), s.IsActive)).ToArray();
    }

    public async Task<SupplierStatementResponse> StatementAsync(string supplierName, DateOnly from, DateOnly to, CancellationToken ct)
    {
        if (from == default || to < from || to.DayNumber - from.DayNumber > 366)
            throw new AppValidationException(new Dictionary<string, string[]> { ["period"] = ["Choose a valid supplier statement period of up to one year."] });
        var name = supplierName?.Trim() ?? "";
        if (string.IsNullOrWhiteSpace(name) || name.Length > 160)
            throw new AppValidationException(new Dictionary<string, string[]> { ["supplier"] = ["Choose a valid supplier name."] });
        var supplier = await db.Suppliers.AsNoTracking().SingleOrDefaultAsync(x => x.TenantId == tenant.TenantId && x.Name.ToLower() == name.ToLower(), ct);
        name = name.ToLower();
        var invoices = await db.PurchaseReceipts.AsNoTracking().Where(x => x.TenantId == tenant.TenantId && x.SupplierName.ToLower() == name)
            .Select(x => new { x.Id, x.InvoiceNumber, x.InvoiceDate, x.GrandTotal }).ToArrayAsync(ct);
        var payments = await db.SupplierPayments.AsNoTracking().Where(x => x.TenantId == tenant.TenantId && x.SupplierName.ToLower() == name)
            .Select(x => new { x.PurchaseReceiptId, x.Amount, x.Method, x.Reference, x.PaidAtUtc }).ToArrayAsync(ct);
        var invoiceNumbers = invoices.ToDictionary(x => x.Id, x => x.InvoiceNumber);
        var events = new List<(DateOnly Date, int Order, SupplierStatementEntry Entry)>();
        foreach (var invoice in invoices)
        {
            var date = invoice.InvoiceDate;
            events.Add((date, 0, new SupplierStatementEntry(date, "Purchase", invoice.InvoiceNumber, "Supplier invoice", invoice.GrandTotal, 0, 0)));
        }
        foreach (var payment in payments)
        {
            var date = DateOnly.FromDateTime(payment.PaidAtUtc.UtcDateTime);
            var creditNote = payment.Method == "CreditNote";
            var decrease = Math.Abs(payment.Amount);
            var reference = payment.PurchaseReceiptId is Guid purchaseId ? invoiceNumbers.GetValueOrDefault(purchaseId) ?? "Unlinked" : "Opening balance";
            var description = creditNote ? "Supplier credit note · " + (payment.Reference ?? "Purchase return") : "Payment · " + payment.Method + (string.IsNullOrWhiteSpace(payment.Reference) ? "" : " · " + payment.Reference);
            events.Add((date, creditNote ? 2 : 1, new SupplierStatementEntry(date, creditNote ? "Purchase return" : "Payment", reference, description, 0, decrease, 0)));
        }
        events.Sort((a, b) => { var date = a.Date.CompareTo(b.Date); if (date != 0) return date; var order = a.Order.CompareTo(b.Order); return order != 0 ? order : string.Compare(a.Entry.Reference, b.Entry.Reference, StringComparison.OrdinalIgnoreCase); });
        var balance = supplier?.OpeningBalance ?? 0m;
        foreach (var item in events.Where(x => x.Date < from)) balance += item.Entry.Increase - item.Entry.Decrease;
        var opening = balance;
        var entries = new List<SupplierStatementEntry>();
        foreach (var item in events.Where(x => x.Date >= from && x.Date <= to))
        {
            balance += item.Entry.Increase - item.Entry.Decrease;
            entries.Add(item.Entry with { Balance = balance });
        }
        return new SupplierStatementResponse(supplier?.Id, supplier?.Name ?? name, from, to, opening, balance, entries.ToArray());
    }

    public async Task<PurchaseReturnReportEntry[]> PurchaseReturnsAsync(DateOnly from, DateOnly to, CancellationToken ct)
    {
        if (from == default || to < from || to.DayNumber - from.DayNumber > 366)
            throw new AppValidationException(new Dictionary<string, string[]> { ["period"] = ["Choose a valid purchase return reporting period of up to one year."] });
        var start = new DateTimeOffset(from.ToDateTime(TimeOnly.MinValue), TimeSpan.Zero);
        var end = new DateTimeOffset(to.AddDays(1).ToDateTime(TimeOnly.MinValue), TimeSpan.Zero);
        var audits = await db.AuditLogs.AsNoTracking().Where(x => x.TenantId == tenant.TenantId && x.Action == "PurchaseReturned" && x.OccurredAtUtc >= start && x.OccurredAtUtc < end)
            .OrderByDescending(x => x.OccurredAtUtc).ToArrayAsync(ct);
        if (audits.Length == 0) return [];
        var payloads = audits.Select(a => (Audit: a, Payload: System.Text.Json.JsonSerializer.Deserialize<Pos.Application.Inventory.PurchaseReturnAuditPayload>(a.AfterJson ?? "{}")!)).ToArray();
        var ids = payloads.Select(x => x.Payload.PurchaseReceiptId).Distinct().ToArray();
        var invoices = await db.PurchaseReceipts.AsNoTracking().Where(x => x.TenantId == tenant.TenantId && ids.Contains(x.Id))
            .Select(x => new { x.Id, x.SupplierName, x.InvoiceNumber, x.InvoiceDate }).ToDictionaryAsync(x => x.Id, ct);
        var productIds = payloads.SelectMany(x => x.Payload.Lines).Select(x => x.ProductId).Distinct().ToArray();
        var products = await db.Products.AsNoTracking().Where(x => x.TenantId == tenant.TenantId && productIds.Contains(x.Id))
            .Select(x => new { x.Id, x.Name, x.Sku }).ToDictionaryAsync(x => x.Id, ct);
        return payloads.Where(x => invoices.ContainsKey(x.Payload.PurchaseReceiptId)).Select(x =>
        {
            var invoice = invoices[x.Payload.PurchaseReceiptId]; var p = x.Payload;
            return new PurchaseReturnReportEntry(x.Audit.EntityId, p.PurchaseReceiptId, invoice.SupplierName, invoice.InvoiceNumber, invoice.InvoiceDate,
                x.Audit.OccurredAtUtc, p.Reason, p.TaxableAmount, p.CgstAmount, p.SgstAmount, p.IgstAmount, p.Total,
                p.Lines.Select(line => products.TryGetValue(line.ProductId, out var product) ? new PurchaseReturnReportLine(line.ProductId, product.Name, product.Sku, line.Quantity) : new PurchaseReturnReportLine(line.ProductId, "Deleted item", "", line.Quantity)).ToArray());
        }).ToArray();
    }
    public async Task<SupplierResponse> CreateAsync(CreateSupplierRequest request, CancellationToken ct)
    {
        var name = request.Name?.Trim() ?? "";
        if (string.IsNullOrWhiteSpace(name) || name.Length > 160 || (request.CompanyName?.Length ?? 0) > 180 || (request.Address?.Length ?? 0) > 500 || (request.Phone?.Length ?? 0) > 32 || request.OpeningBalance < 0 || request.OpeningBalance != decimal.Round(request.OpeningBalance, 2) || request.OpeningBalanceDirection is not ("Debit" or "Credit"))
            throw new AppValidationException(new Dictionary<string, string[]> { ["supplier"] = ["Enter a supplier name and valid contact and opening balance details."] });
        if (await db.Suppliers.AnyAsync(s => s.TenantId == tenant.TenantId && s.Name.ToLower() == name.ToLower(), ct))
            throw new ConflictException("A supplier with this name already exists. Use a distinct name.");
        var supplier = new Supplier
        {
            Id = Guid.NewGuid(), TenantId = tenant.TenantId, Name = name, CompanyName = request.CompanyName?.Trim() ?? "",
            Phone = string.IsNullOrWhiteSpace(request.Phone) ? null : request.Phone.Trim(), Address = request.Address?.Trim() ?? "",
            OpeningBalance = request.OpeningBalanceDirection == "Debit" ? -request.OpeningBalance : request.OpeningBalance
        };
        db.Suppliers.Add(supplier);
        db.AuditLogs.Add(new AuditLog { Id = Guid.NewGuid(), TenantId = tenant.TenantId, ActorUserId = tenant.UserId, Action = "SupplierCreated", EntityName = "Supplier", EntityId = supplier.Id, OccurredAtUtc = DateTimeOffset.UtcNow, AfterJson = JsonSerializer.Serialize(supplier) });
        db.OutboxEvents.Add(new OutboxEvent { Id = Guid.NewGuid(), TenantId = tenant.TenantId, EventType = "SupplierCreated", PayloadJson = JsonSerializer.Serialize(supplier), OccurredAtUtc = DateTimeOffset.UtcNow });
        await db.SaveChangesAsync(ct);
        return new SupplierResponse(supplier.Id, supplier.Name, supplier.CompanyName, supplier.Phone, supplier.Address, supplier.OpeningBalance, supplier.OpeningBalance, supplier.IsActive);
    }

    public async Task<SupplierResponse> UpdateAsync(Guid id, UpdateSupplierRequest request, CancellationToken ct)
    {
        var name = request.Name?.Trim() ?? "";
        var supplier = await db.Suppliers.SingleOrDefaultAsync(s => s.TenantId == tenant.TenantId && s.Id == id && s.IsActive, ct)
            ?? throw new NotFoundException("Supplier was not found.");
        if (string.IsNullOrWhiteSpace(name) || name.Length > 160 || (request.CompanyName?.Length ?? 0) > 180 || (request.Address?.Length ?? 0) > 500 || (request.Phone?.Length ?? 0) > 32 || request.OpeningDebit < 0 || request.OpeningDebit != decimal.Round(request.OpeningDebit, 2))
            throw new AppValidationException(new Dictionary<string, string[]> { ["supplier"] = ["Enter a supplier name and valid contact and opening debit details."] });
        if (await db.Suppliers.AnyAsync(s => s.TenantId == tenant.TenantId && s.Id != id && s.Name.ToLower() == name.ToLower(), ct))
            throw new ConflictException("A supplier with this name already exists. Use a distinct name.");

        var oldName = supplier.Name;
        if (!string.Equals(oldName, name, StringComparison.OrdinalIgnoreCase))
        {
            var invoices = await db.PurchaseReceipts.Where(p => p.TenantId == tenant.TenantId && p.SupplierName == oldName).ToArrayAsync(ct);
            foreach (var invoice in invoices) invoice.SupplierName = name;
            var payments = await db.SupplierPayments.Where(p => p.TenantId == tenant.TenantId && p.SupplierName == oldName).ToArrayAsync(ct);
            foreach (var payment in payments) payment.SupplierName = name;
        }
        supplier.Name = name;
        supplier.CompanyName = request.CompanyName?.Trim() ?? "";
        supplier.Address = request.Address?.Trim() ?? "";
        supplier.Phone = string.IsNullOrWhiteSpace(request.Phone) ? null : request.Phone.Trim();
        // Preserve legacy opening credits unless a debit is explicitly entered.
        if (supplier.OpeningBalance <= 0 || request.OpeningDebit > 0) supplier.OpeningBalance = -request.OpeningDebit;
        db.AuditLogs.Add(new AuditLog { Id = Guid.NewGuid(), TenantId = tenant.TenantId, ActorUserId = tenant.UserId, Action = "SupplierUpdated", EntityName = "Supplier", EntityId = id, OccurredAtUtc = DateTimeOffset.UtcNow, AfterJson = System.Text.Json.JsonSerializer.Serialize(supplier) });
        db.OutboxEvents.Add(new OutboxEvent { Id = Guid.NewGuid(), TenantId = tenant.TenantId, EventType = "SupplierUpdated", PayloadJson = System.Text.Json.JsonSerializer.Serialize(supplier), OccurredAtUtc = DateTimeOffset.UtcNow });
        await db.SaveChangesAsync(ct);
        return (await ListAsync(ct)).Single(x => x.Id == id);
    }

    public async Task DeactivateAsync(Guid id, CancellationToken ct)
    {
        var supplier = await db.Suppliers.SingleOrDefaultAsync(s => s.TenantId == tenant.TenantId && s.Id == id && s.IsActive, ct)
            ?? throw new NotFoundException("Supplier was not found.");
        supplier.IsActive = false;
        db.AuditLogs.Add(new AuditLog { Id = Guid.NewGuid(), TenantId = tenant.TenantId, ActorUserId = tenant.UserId, Action = "SupplierDeactivated", EntityName = "Supplier", EntityId = id, OccurredAtUtc = DateTimeOffset.UtcNow, AfterJson = System.Text.Json.JsonSerializer.Serialize(supplier) });
        db.OutboxEvents.Add(new OutboxEvent { Id = Guid.NewGuid(), TenantId = tenant.TenantId, EventType = "SupplierDeactivated", PayloadJson = System.Text.Json.JsonSerializer.Serialize(supplier), OccurredAtUtc = DateTimeOffset.UtcNow });
        await db.SaveChangesAsync(ct);
    }
}
