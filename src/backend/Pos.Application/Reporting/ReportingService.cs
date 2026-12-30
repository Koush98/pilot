using Microsoft.EntityFrameworkCore;
using Pos.Application.Common;
using Pos.Domain.Common;
using Pos.Domain.Sales;
using Pos.Infrastructure.Persistence;

namespace Pos.Application.Reporting;

public sealed class ReportingService
{
    private readonly CommerceDbContext _db;
    private readonly ITenantContext _tenant;

    public ReportingService(CommerceDbContext db, ITenantContext tenant)
    {
        _db = db;
        _tenant = tenant;
    }

    public async Task<TodayReportResponse> TodayAsync(CancellationToken cancellationToken)
    {
        var today = new DateTimeOffset(DateTime.UtcNow.Date, TimeSpan.Zero);
        var tomorrow = today.AddDays(1);
        var sales = _db.Sales.AsNoTracking()
            .Where(s => s.TenantId == _tenant.TenantId && s.Status == SaleStatus.Completed && s.CompletedAtUtc >= today && s.CompletedAtUtc < tomorrow);
        var saleIds = sales.Select(s => s.Id);
        var summary = await sales.GroupBy(_ => 1).Select(group => new { Count = group.Count(), Total = group.Sum(s => s.GrandTotal) })
            .SingleOrDefaultAsync(cancellationToken);

        var top = await _db.SaleLines.AsNoTracking()
            .Where(l => l.TenantId == _tenant.TenantId && saleIds.Contains(l.SaleId))
            .GroupBy(l => new { l.ProductId, l.ProductNameSnapshot })
            .OrderByDescending(g => g.Sum(x => x.LineTotal))
            .Select(g => new TopProductResponse(g.Key.ProductId, g.Key.ProductNameSnapshot, g.Sum(x => x.Quantity), g.Sum(x => x.LineTotal)))
            .Take(5)
            .ToArrayAsync(cancellationToken);

        var itemsSold = await _db.SaleLines.AsNoTracking()
            .Where(l => l.TenantId == _tenant.TenantId && saleIds.Contains(l.SaleId))
            .SumAsync(l => (decimal?)l.Quantity, cancellationToken) ?? 0;

        var paymentMix = await _db.Payments.AsNoTracking()
            .Where(p => p.TenantId == _tenant.TenantId && saleIds.Contains(p.SaleId))
            .GroupBy(p => p.Method)
            .OrderByDescending(g => g.Sum(x => x.Amount))
            .Select(g => new PaymentMixResponse(g.Key.ToString(), g.Sum(x => x.Amount), g.Count()))
            .ToArrayAsync(cancellationToken);

        var low = await _db.InventoryTransactions.AsNoTracking()
            .Where(t => t.TenantId == _tenant.TenantId)
            .GroupBy(t => t.ProductId)
            .Select(g => new { ProductId = g.Key, QuantityOnHand = g.Sum(x => x.QuantityDelta) })
            .Where(x => x.QuantityOnHand <= 10)
            .Join(_db.Products.AsNoTracking().Where(p => p.TenantId == _tenant.TenantId), b => b.ProductId, p => p.Id, (b, p) => new LowStockProductResponse(b.ProductId, p.Name, b.QuantityOnHand))
            .ToArrayAsync(cancellationToken);

        var revenue = Money.Round(summary?.Total ?? 0);
        var corrections = _db.SaleCorrections.AsNoTracking().Where(c => c.TenantId == _tenant.TenantId && c.OccurredAtUtc >= today && c.OccurredAtUtc < tomorrow);
        var correctionIds = corrections.Select(c => c.Id);
        var refundMix = await _db.SaleRefunds.AsNoTracking().Where(r => r.TenantId == _tenant.TenantId && correctionIds.Contains(r.CorrectionId))
            .GroupBy(r => r.Method).Select(g => new PaymentMixResponse(g.Key.ToString(), g.Sum(r => r.Amount), g.Count())).ToArrayAsync(cancellationToken);
        var refundTotal = await corrections.SumAsync(c => (decimal?)c.Total, cancellationToken) ?? 0;
        var taxableSales = await _db.SaleLines.AsNoTracking()
            .Where(l => l.TenantId == _tenant.TenantId && saleIds.Contains(l.SaleId))
            .SumAsync(l => (decimal?)l.TaxableAmount, cancellationToken) ?? 0;
        var soldCost = await _db.InventoryTransactions.AsNoTracking()
            .Where(i => i.TenantId == _tenant.TenantId && i.Type == Pos.Domain.Inventory.InventoryTransactionType.Sale && i.SourceDocumentType == "Sale" && i.OccurredAtUtc >= today && i.OccurredAtUtc < tomorrow)
            .SumAsync(i => (decimal?)(-i.QuantityDelta * (i.UnitCost ?? 0)), cancellationToken) ?? 0;
        var returnedLines = await (
            from correctionLine in _db.SaleCorrectionLines.AsNoTracking()
            join correction in corrections on correctionLine.CorrectionId equals correction.Id
            join saleLine in _db.SaleLines.AsNoTracking() on new { correctionLine.TenantId, correctionLine.SaleLineId } equals new { saleLine.TenantId, SaleLineId = saleLine.Id }
            select new { correction.SaleId, saleLine.ProductId, correctionLine.Quantity, correctionLine.TaxableAmount }
        ).ToArrayAsync(cancellationToken);
        var returnedTaxable = returnedLines.Sum(line => line.TaxableAmount);
        var returnedCost = 0m;
        var restockedLines = await (
            from correctionLine in _db.SaleCorrectionLines.AsNoTracking()
            join correction in corrections on correctionLine.CorrectionId equals correction.Id
            join saleLine in _db.SaleLines.AsNoTracking() on new { correctionLine.TenantId, correctionLine.SaleLineId } equals new { saleLine.TenantId, SaleLineId = saleLine.Id }
            where correctionLine.Restock
            select new { correction.SaleId, saleLine.ProductId, correctionLine.Quantity }
        ).ToArrayAsync(cancellationToken);
        if (restockedLines.Length > 0)
        {
            var returnSaleIds = restockedLines.Select(line => line.SaleId).Distinct().ToArray();
            var returnProductIds = restockedLines.Select(line => line.ProductId).Distinct().ToArray();
            var originalCosts = await _db.InventoryTransactions.AsNoTracking()
                .Where(i => i.TenantId == _tenant.TenantId && i.Type == Pos.Domain.Inventory.InventoryTransactionType.Sale && i.SourceDocumentType == "Sale" && returnSaleIds.Contains(i.SourceDocumentId!.Value) && returnProductIds.Contains(i.ProductId) && i.UnitCost != null)
                .Select(i => new { SaleId = i.SourceDocumentId!.Value, i.ProductId, i.QuantityDelta, Cost = i.UnitCost!.Value })
                .ToArrayAsync(cancellationToken);
            var unitCosts = originalCosts.GroupBy(i => (i.SaleId, i.ProductId)).ToDictionary(g => g.Key,
                g => g.Sum(i => -i.QuantityDelta * i.Cost) / g.Sum(i => -i.QuantityDelta));
            returnedCost = restockedLines.Sum(line => unitCosts.TryGetValue((line.SaleId, line.ProductId), out var unitCost) ? unitCost * line.Quantity : 0);
        }
        var grossProfit = Money.Round(taxableSales - returnedTaxable - soldCost + returnedCost);
        var count = summary?.Count ?? 0;
        return new TodayReportResponse(revenue - refundTotal, count, count == 0 ? 0 : Money.Round(summary!.Total / count), itemsSold, paymentMix, top, low, revenue, refundTotal, refundMix, grossProfit);
    }
}
