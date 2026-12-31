using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Pos.Application.Common;
using Pos.Domain.Common;
using Pos.Infrastructure.Persistence;

namespace Pos.Application.Retail;

public sealed record CustomerBalance(Guid CustomerId, string CustomerName, string? Phone, decimal CreditLimit, decimal Outstanding, decimal AvailableCredit);
public sealed record AccountEntryResponse(Guid Id, Guid? SaleId, string Kind, decimal Amount, string? Reference, DateTimeOffset OccurredAtUtc);
public sealed record CustomerStatementEntry(Guid Id, Guid? SaleId, string Kind, decimal Amount, string? Reference, DateTimeOffset OccurredAtUtc, decimal Balance, string? Items);
public sealed record CustomerStatementResponse(Guid CustomerId, string CustomerName, DateOnly From, DateOnly To, decimal OpeningBalance, decimal ClosingBalance, CustomerStatementEntry[] Entries);
public sealed record RepaymentRequest(Guid ClientGeneratedId, decimal Amount, string Method, string? Reference);
public sealed record SupplierPaymentRequest(Guid ClientGeneratedId, Guid? PurchaseReceiptId, decimal Amount, string Method, string? Reference, string? SupplierName = null);
public sealed record SupplierPaymentSummary(Guid Id, string SupplierName, string InvoiceNumber, decimal Amount, string Method, string? Reference, DateTimeOffset PaidAtUtc);
public sealed record GstRateSummary(decimal Rate, decimal TaxableAmount, decimal Cgst, decimal Sgst, decimal Igst);
public sealed record GstPreparation(DateOnly From, DateOnly To, decimal SalesTaxable, decimal SalesCgst, decimal SalesSgst, decimal SalesIgst, decimal PurchaseTaxable, decimal PurchaseCgst, decimal PurchaseSgst, decimal PurchaseIgst, decimal EligibleInputTax, GstRateSummary[] SalesByRate, GstRateSummary[] PurchasesByRate, string Notice);

public sealed class AccountAndTaxService(CommerceDbContext db, ITenantContext tenant)
{
    public async Task<CustomerBalance[]> CustomerBalancesAsync(CancellationToken ct)
    {
        var customers = await db.Customers.AsNoTracking().Where(c => c.TenantId == tenant.TenantId && !c.IsWalkIn).OrderBy(c => c.DisplayName).ToArrayAsync(ct);
        var sums = await db.CustomerAccountEntries.AsNoTracking().Where(x => x.TenantId == tenant.TenantId).GroupBy(x => x.CustomerId).Select(g => new { CustomerId = g.Key, Balance = g.Sum(x => x.Amount) }).ToDictionaryAsync(x => x.CustomerId, x => x.Balance, ct);
        return customers.Select(c => { var balance = sums.GetValueOrDefault(c.Id); return new CustomerBalance(c.Id, c.DisplayName, c.Phone, c.CreditLimit, balance, c.CreditLimit > 0 ? Math.Max(0, c.CreditLimit - balance) : 0); }).ToArray();
    }

    public async Task<AccountEntryResponse[]> CustomerEntriesAsync(Guid customerId, CancellationToken ct)
    {
        if (!await db.Customers.AnyAsync(c => c.TenantId == tenant.TenantId && c.Id == customerId, ct)) throw new NotFoundException("Customer was not found.");
        return await db.CustomerAccountEntries.AsNoTracking().Where(x => x.TenantId == tenant.TenantId && x.CustomerId == customerId).OrderByDescending(x => x.OccurredAtUtc).Take(200).Select(x => new AccountEntryResponse(x.Id, x.SaleId, x.Kind, x.Amount, x.Reference, x.OccurredAtUtc)).ToArrayAsync(ct);
    }

    public async Task<CustomerStatementResponse> CustomerStatementAsync(Guid customerId, DateOnly from, DateOnly to, CancellationToken ct)
    {
        if (from == default || to < from || to.DayNumber - from.DayNumber > 366)
            throw RetailTransactions.Invalid("period", "Choose a valid customer statement period of up to one year.");
        var customer = await db.Customers.AsNoTracking().SingleOrDefaultAsync(c => c.TenantId == tenant.TenantId && c.Id == customerId, ct)
            ?? throw new NotFoundException("Customer was not found.");
        var start = new DateTimeOffset(from.ToDateTime(TimeOnly.MinValue), TimeSpan.Zero);
        var end = new DateTimeOffset(to.AddDays(1).ToDateTime(TimeOnly.MinValue), TimeSpan.Zero);
        var query = db.CustomerAccountEntries.AsNoTracking().Where(x => x.TenantId == tenant.TenantId && x.CustomerId == customerId);
        var opening = await query.Where(x => x.OccurredAtUtc < start).SumAsync(x => (decimal?)x.Amount, ct) ?? 0m;
        var source = await query.Where(x => x.OccurredAtUtc >= start && x.OccurredAtUtc < end)
            .OrderBy(x => x.OccurredAtUtc).ThenBy(x => x.Id)
            .Select(x => new { x.Id, x.SaleId, x.Kind, x.Amount, x.Reference, x.OccurredAtUtc }).ToArrayAsync(ct);
        var saleIds = source.Where(x => x.SaleId != null).Select(x => x.SaleId!.Value).Distinct().ToArray();
        var saleItems = await db.SaleLines.AsNoTracking().Where(line => line.TenantId == tenant.TenantId && saleIds.Contains(line.SaleId))
            .OrderBy(line => line.ProductNameSnapshot).Select(line => new { line.SaleId, line.ProductNameSnapshot, line.Quantity }).ToArrayAsync(ct);
        var itemDescriptions = saleItems.GroupBy(line => line.SaleId).ToDictionary(group => group.Key,
            group => string.Join(", ", group.Select(line => $"{line.ProductNameSnapshot} × {line.Quantity:0.###}")));
        var balance = opening;
        var entries = source.Select(x =>
        {
            balance += x.Amount;
            return new CustomerStatementEntry(x.Id, x.SaleId, x.Kind, x.Amount, x.Reference, x.OccurredAtUtc, balance,
                x.SaleId is { } id ? itemDescriptions.GetValueOrDefault(id) : null);
        }).ToArray();
        return new CustomerStatementResponse(customer.Id, customer.DisplayName, from, to, opening, balance, entries);
    }
    public async Task<AccountEntryResponse> RecordRepaymentAsync(Guid customerId, RepaymentRequest r, CancellationToken ct)
    {
        if (r.ClientGeneratedId == Guid.Empty || r.Amount <= 0 || r.Amount != Money.Round(r.Amount) || r.Method is not ("Cash" or "UPI" or "Card" or "Bank")) throw RetailTransactions.Invalid("repayment", "Choose a customer, payment method, and valid amount.");
        await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable, ct);
        await TransactionLocks.LockAsync(db, $"customer-account:{tenant.TenantId}:{customerId}", ct);
        var customer = await db.Customers.SingleOrDefaultAsync(c => c.TenantId == tenant.TenantId && c.Id == customerId, ct) ?? throw new NotFoundException("Customer was not found.");
        var prior = await db.CustomerAccountEntries.SingleOrDefaultAsync(x => x.TenantId == tenant.TenantId && x.ClientGeneratedId == r.ClientGeneratedId, ct);
        if (prior is not null) { if (prior.CustomerId != customerId || prior.Kind != "Repayment" || prior.Amount != -r.Amount || prior.Reference != (string.IsNullOrWhiteSpace(r.Reference) ? r.Method : r.Reference.Trim())) throw new ConflictException("Repayment request ID was already used with different details."); await tx.CommitAsync(ct); return new(prior.Id, prior.SaleId, prior.Kind, prior.Amount, prior.Reference, prior.OccurredAtUtc); }
        var balance = await db.CustomerAccountEntries.Where(x => x.TenantId == tenant.TenantId && x.CustomerId == customerId).SumAsync(x => x.Amount, ct);
        if (r.Amount > balance) throw RetailTransactions.Invalid("repayment", $"Amount exceeds outstanding balance {Money.Round(balance):0.00}.");
        var entry = new CustomerAccountEntry { Id = Guid.NewGuid(), TenantId = tenant.TenantId, ClientGeneratedId = r.ClientGeneratedId, CustomerId = customerId, Kind = "Repayment", Amount = -r.Amount, Reference = string.IsNullOrWhiteSpace(r.Reference) ? r.Method : r.Reference.Trim(), OccurredAtUtc = DateTimeOffset.UtcNow, CreatedByUserId = tenant.UserId };
        db.CustomerAccountEntries.Add(entry);
        RetailTransactions.Audit(db, tenant, "CustomerRepaymentRecorded", "Customer", customerId, Guid.Empty, new { entry.Amount, entry.Reference });
        await db.SaveChangesAsync(ct); await tx.CommitAsync(ct);
        return new(entry.Id, null, entry.Kind, entry.Amount, entry.Reference, entry.OccurredAtUtc);
    }

    public async Task RecordSupplierPaymentAsync(SupplierPaymentRequest r, CancellationToken ct)
    {
        if (r.ClientGeneratedId == Guid.Empty || r.Amount <= 0 || r.Amount != Money.Round(r.Amount) || r.Method is not ("Cash" or "UPI" or "Card" or "Bank")) throw RetailTransactions.Invalid("supplierPayment", "Choose a supplier, payment method, and valid amount.");
        await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable, ct);
        await TransactionLocks.LockAsync(db, $"supplier-payment:{tenant.TenantId}:{r.ClientGeneratedId}", ct);
        var purchase = r.PurchaseReceiptId is Guid purchaseId
            ? await db.PurchaseReceipts.SingleOrDefaultAsync(x => x.TenantId == tenant.TenantId && x.Id == purchaseId, ct) ?? throw new NotFoundException("Purchase invoice was not found.")
            : null;
        var supplierName = purchase?.SupplierName ?? r.SupplierName?.Trim();
        if (string.IsNullOrWhiteSpace(supplierName) || supplierName.Length > 160 || !await db.Suppliers.AnyAsync(s => s.TenantId == tenant.TenantId && s.IsActive && s.Name.ToLower() == supplierName.ToLower(), ct))
            throw new NotFoundException("Supplier was not found.");
        var existing = await db.SupplierPayments.SingleOrDefaultAsync(x => x.TenantId == tenant.TenantId && x.ClientGeneratedId == r.ClientGeneratedId, ct);
        if (existing is not null) { if (existing.PurchaseReceiptId != r.PurchaseReceiptId || !existing.SupplierName.Equals(supplierName, StringComparison.OrdinalIgnoreCase) || existing.Amount != r.Amount || existing.Method != r.Method || existing.Reference != r.Reference?.Trim()) throw new ConflictException("Supplier payment request ID was already used with different details."); await tx.CommitAsync(ct); return; }
        if (purchase is not null)
        {
            var creditNotes = await db.SupplierPayments.Where(x => x.TenantId == tenant.TenantId && x.PurchaseReceiptId == purchase.Id && x.Method == "CreditNote").SumAsync(x => (decimal?)-x.Amount, ct) ?? 0;
            if (r.Amount > purchase.GrandTotal - purchase.PaidAmount - creditNotes) throw RetailTransactions.Invalid("amount", "Payment exceeds this supplier invoice balance after purchase returns.");
        }
        else
        {
            var supplier = await db.Suppliers.SingleAsync(s => s.TenantId == tenant.TenantId && s.IsActive && s.Name.ToLower() == supplierName.ToLower(), ct);
            var openingPayments = await db.SupplierPayments.Where(p => p.TenantId == tenant.TenantId && p.PurchaseReceiptId == null && p.SupplierName.ToLower() == supplierName.ToLower() && p.Method != "CreditNote").SumAsync(p => (decimal?)p.Amount, ct) ?? 0;
            var openingDue = supplier.OpeningBalance - openingPayments;
            if (r.Amount > openingDue) throw RetailTransactions.Invalid("amount", "Payment exceeds the supplier's remaining balance.");
        }
        var payment = new SupplierPayment { Id = Guid.NewGuid(), TenantId = tenant.TenantId, ClientGeneratedId = r.ClientGeneratedId, PurchaseReceiptId = purchase?.Id, SupplierName = supplierName, Amount = r.Amount, Method = r.Method, Reference = r.Reference?.Trim(), PaidAtUtc = DateTimeOffset.UtcNow, CreatedByUserId = tenant.UserId };
        if (purchase is not null) purchase.PaidAmount = Money.Round(purchase.PaidAmount + r.Amount);
        db.SupplierPayments.Add(payment);
        RetailTransactions.Audit(db, tenant, "SupplierPaymentRecorded", purchase is null ? "Supplier" : "PurchaseReceipt", purchase?.Id ?? Guid.Empty, Guid.Empty, new { payment.SupplierName, payment.Amount, payment.Method, payment.Reference });
        await db.SaveChangesAsync(ct); await tx.CommitAsync(ct);
    }

    public async Task<SupplierPaymentSummary[]> SupplierPaymentsAsync(CancellationToken ct) => await (
        from payment in db.SupplierPayments.AsNoTracking()
        join purchase in db.PurchaseReceipts.AsNoTracking() on new { payment.TenantId, PurchaseReceiptId = payment.PurchaseReceiptId } equals new { purchase.TenantId, PurchaseReceiptId = (Guid?)purchase.Id } into invoices
        from purchase in invoices.DefaultIfEmpty()
        where payment.TenantId == tenant.TenantId
        orderby payment.PaidAtUtc descending
        select new SupplierPaymentSummary(payment.Id, payment.SupplierName, purchase == null ? (payment.PurchaseReceiptId == null ? "Opening balance" : "Unlinked") : purchase.InvoiceNumber, payment.Amount, payment.Method, payment.Reference, payment.PaidAtUtc)
    ).Take(200).ToArrayAsync(ct);

    // Read all relevant records in one repeatable-read snapshot; cap rather than silently
    // truncating. No tenant identifier is accepted from the caller.
    public async Task<AccountingExport> AccountingExportAsync(DateOnly from, DateOnly to, CancellationToken ct)
    {
        if (from == default || to < from || to == DateOnly.MaxValue || to.DayNumber - from.DayNumber > 366)
            throw RetailTransactions.Invalid("period", "Choose an accounting period of up to one year.");
        const int limit = 10000;
        var ist = TimeSpan.FromMinutes(330);
        var start = new DateTimeOffset(from.ToDateTime(TimeOnly.MinValue), ist).ToUniversalTime();
        var end = new DateTimeOffset(to.AddDays(1).ToDateTime(TimeOnly.MinValue), ist).ToUniversalTime();
        await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        var saleRows = await (from sale in db.Sales.AsNoTracking()
                              join line in db.SaleLines.AsNoTracking() on new { sale.TenantId, SaleId = sale.Id } equals new { line.TenantId, line.SaleId }
                              where sale.TenantId == tenant.TenantId && sale.Status == Pos.Domain.Sales.SaleStatus.Completed && sale.CompletedAtUtc >= start && sale.CompletedAtUtc < end
                              group line by new { sale.Id, sale.InvoiceNumber, sale.CompletedAtUtc, sale.GrandTotal } into g
                              select new { g.Key.Id, g.Key.InvoiceNumber, Date = g.Key.CompletedAtUtc!.Value, g.Key.GrandTotal, Taxable = g.Sum(l => l.TaxableAmount), Cgst = g.Sum(l => l.CgstAmount), Sgst = g.Sum(l => l.SgstAmount), Igst = g.Sum(l => l.IgstAmount) }).Take(limit + 1).ToArrayAsync(ct);
        var corrections = await (from correction in db.SaleCorrections.AsNoTracking()
                                 join line in db.SaleCorrectionLines.AsNoTracking() on new { correction.TenantId, CorrectionId = correction.Id } equals new { line.TenantId, line.CorrectionId }
                                 where correction.TenantId == tenant.TenantId && correction.OccurredAtUtc >= start && correction.OccurredAtUtc < end
                                 group line by new { correction.Id, correction.Number, correction.OccurredAtUtc, correction.Total } into g
                                 select new { g.Key.Id, g.Key.Number, Date = g.Key.OccurredAtUtc, g.Key.Total, Taxable = g.Sum(l => l.TaxableAmount), Cgst = g.Sum(l => l.CgstAmount), Sgst = g.Sum(l => l.SgstAmount), Igst = g.Sum(l => l.IgstAmount) }).Take(limit + 1).ToArrayAsync(ct);
        var purchases = await db.PurchaseReceipts.AsNoTracking().Where(p => p.TenantId == tenant.TenantId && p.InvoiceDate >= from && p.InvoiceDate <= to)
            .OrderBy(p => p.Id).Take(limit + 1).Select(p => new { p.Id, p.InvoiceNumber, p.InvoiceDate, p.TaxableAmount, p.CgstAmount, p.SgstAmount, p.IgstAmount, p.GrandTotal }).ToArrayAsync(ct);
        var returns = await db.AuditLogs.AsNoTracking().Where(a => a.TenantId == tenant.TenantId && a.Action == "PurchaseReturned" && a.OccurredAtUtc >= start && a.OccurredAtUtc < end)
            .OrderBy(a => a.Id).Take(limit + 1).Select(a => new { Id = a.EntityId, a.OccurredAtUtc, a.AfterJson }).ToArrayAsync(ct);
        if (saleRows.Length + corrections.Length + purchases.Length + returns.Length > limit)
            throw RetailTransactions.Invalid("period", "More than 10,000 accounting documents. Choose a shorter period.");
        string Date(DateTimeOffset value) => value.ToOffset(ist).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var rows = saleRows.Select(r => new AccountingExportRow("Sale", r.Id, r.InvoiceNumber, Date(r.Date), r.Taxable, r.Cgst, r.Sgst, r.Igst, r.GrandTotal))
            .Concat(corrections.Select(r => new AccountingExportRow("Sales return", r.Id, r.Number, Date(r.Date), r.Taxable, r.Cgst, r.Sgst, r.Igst, r.Total)))
            .Concat(purchases.Select(r => new AccountingExportRow("Purchase", r.Id, r.InvoiceNumber, r.InvoiceDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), r.TaxableAmount, r.CgstAmount, r.SgstAmount, r.IgstAmount, r.GrandTotal)))
            .Concat(returns.Select(r => {
                var payload = System.Text.Json.JsonSerializer.Deserialize<Pos.Application.Inventory.PurchaseReturnAuditPayload>(r.AfterJson ?? "{}")
                    ?? throw new InvalidOperationException("Purchase return could not be read.");
                return new AccountingExportRow("Purchase return", r.Id, payload.PurchaseReceiptId.ToString(), Date(r.OccurredAtUtc), payload.TaxableAmount, payload.CgstAmount, payload.SgstAmount, payload.IgstAmount, payload.Total);
            })).OrderBy(r => r.Date).ThenBy(r => r.SourceId).ToArray();
        await tx.CommitAsync(ct);
        return new(from, to, rows);
    }

    public async Task<GstPreparation> GstAsync(DateOnly from, DateOnly to, CancellationToken ct)
    {
        if (from == default || to < from || to == DateOnly.MaxValue || to.DayNumber - from.DayNumber > 366) throw RetailTransactions.Invalid("period", "Choose a valid return period of up to one year.");
        var ist = TimeSpan.FromMinutes(330);
        var start = new DateTimeOffset(from.ToDateTime(TimeOnly.MinValue), ist).ToUniversalTime(); var end = new DateTimeOffset(to.AddDays(1).ToDateTime(TimeOnly.MinValue), ist).ToUniversalTime();
        var sales = await (from line in db.SaleLines.AsNoTracking()
                           join sale in db.Sales.AsNoTracking() on new { line.TenantId, SaleId = line.SaleId } equals new { sale.TenantId, SaleId = sale.Id }
                           where line.TenantId == tenant.TenantId && sale.Status == Pos.Domain.Sales.SaleStatus.Completed && sale.CompletedAtUtc >= start && sale.CompletedAtUtc < end
                           select new { Rate = line.TaxRate, Taxable = line.TaxableAmount, Cgst = line.CgstAmount, Sgst = line.SgstAmount, Igst = line.IgstAmount }).ToArrayAsync(ct);
        var refunds = await (from line in db.SaleCorrectionLines.AsNoTracking()
                             join saleLine in db.SaleLines.AsNoTracking() on new { line.TenantId, SaleLineId = line.SaleLineId } equals new { saleLine.TenantId, SaleLineId = saleLine.Id }
                             join correction in db.SaleCorrections.AsNoTracking() on new { line.TenantId, CorrectionId = line.CorrectionId } equals new { correction.TenantId, CorrectionId = correction.Id }
                             where line.TenantId == tenant.TenantId && correction.OccurredAtUtc >= start && correction.OccurredAtUtc < end
                             select new { Rate = saleLine.TaxRate, Taxable = -line.TaxableAmount, Cgst = -line.CgstAmount, Sgst = -line.SgstAmount, Igst = -line.IgstAmount }).ToArrayAsync(ct);
        var purchases = await db.PurchaseReceipts.AsNoTracking().Where(x => x.TenantId == tenant.TenantId && x.InvoiceDate >= from && x.InvoiceDate <= to).ToArrayAsync(ct);
        var purchaseTotals = purchases.Where(p => p.InputTaxCreditEligible).ToArray();
        var purchaseReturnAudits = await db.AuditLogs.AsNoTracking().Where(x => x.TenantId == tenant.TenantId && x.Action == "PurchaseReturned" && x.OccurredAtUtc >= start && x.OccurredAtUtc < end).Select(x => x.AfterJson).ToArrayAsync(ct);
        var purchaseReturnCandidates = purchaseReturnAudits.Select(json => System.Text.Json.JsonSerializer.Deserialize<Pos.Application.Inventory.PurchaseReturnAuditPayload>(json ?? "{}")!).ToArray();
        var returnInvoiceIds = purchaseReturnCandidates.Select(x => x.PurchaseReceiptId).Distinct().ToArray();
        var eligibleReturnInvoiceIds = await db.PurchaseReceipts.AsNoTracking().Where(x => x.TenantId == tenant.TenantId && x.InputTaxCreditEligible && returnInvoiceIds.Contains(x.Id)).Select(x => x.Id).ToArrayAsync(ct);
        var eligibleReturnIds = eligibleReturnInvoiceIds.ToHashSet();
        var purchaseReturns = purchaseReturnCandidates.Where(x => eligibleReturnIds.Contains(x.PurchaseReceiptId)).ToArray();
        var returnedTaxable = purchaseReturns.Sum(x => x.TaxableAmount); var returnedCgst = purchaseReturns.Sum(x => x.CgstAmount);
        var returnedSgst = purchaseReturns.Sum(x => x.SgstAmount); var returnedIgst = purchaseReturns.Sum(x => x.IgstAmount);
        var bySales = sales.Concat(refunds).GroupBy(x => x.Rate).Select(g => new GstRateSummary(g.Key, g.Sum(x => x.Taxable), g.Sum(x => x.Cgst), g.Sum(x => x.Sgst), g.Sum(x => x.Igst))).ToArray();
        var netSales = sales.Concat(refunds).ToArray();
        return new(from, to, netSales.Sum(x => x.Taxable), netSales.Sum(x => x.Cgst), netSales.Sum(x => x.Sgst), netSales.Sum(x => x.Igst),
            purchaseTotals.Sum(x => x.TaxableAmount) - returnedTaxable, purchaseTotals.Sum(x => x.CgstAmount) - returnedCgst,
            purchaseTotals.Sum(x => x.SgstAmount) - returnedSgst, purchaseTotals.Sum(x => x.IgstAmount) - returnedIgst,
            purchaseTotals.Sum(x => x.CgstAmount + x.SgstAmount + x.IgstAmount) - returnedCgst - returnedSgst - returnedIgst,
            bySales, [], "Preparation summary only (India business dates). Purchase returns reduce eligible input tax when linked to ITC-eligible invoices. Verify classifications, credit notes, ITC eligibility, and figures with your accountant before filing on the GST portal.");
    }

    public async Task<string> GstCsvAsync(DateOnly from, DateOnly to, CancellationToken ct)
    {
        var report = await GstAsync(from, to, ct); var rows = new List<string> { "Section,Tax rate,Taxable amount,CGST,SGST,IGST" };
        rows.AddRange(report.SalesByRate.Select(x => $"Outward,{x.Rate.ToString(CultureInfo.InvariantCulture)},{x.TaxableAmount.ToString(CultureInfo.InvariantCulture)},{x.Cgst.ToString(CultureInfo.InvariantCulture)},{x.Sgst.ToString(CultureInfo.InvariantCulture)},{x.Igst.ToString(CultureInfo.InvariantCulture)}"));
        rows.Add($"Eligible inward,,{report.PurchaseTaxable.ToString(CultureInfo.InvariantCulture)},{report.PurchaseCgst.ToString(CultureInfo.InvariantCulture)},{report.PurchaseSgst.ToString(CultureInfo.InvariantCulture)},{report.PurchaseIgst.ToString(CultureInfo.InvariantCulture)}");
        return string.Join("\r\n", rows);
    }
}
