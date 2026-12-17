using System.Data;
using Microsoft.EntityFrameworkCore;
using Pos.Application.Common;
using Pos.Application.Retail;
using Pos.Domain.Liquor;
using Pos.Domain.Tenancy;
using Pos.Infrastructure.Persistence;
using Movement = Pos.Domain.Inventory.InventoryTransactionType;

namespace Pos.Application.Liquor;

public sealed class LiquorService(CommerceDbContext db, ITenantContext tenant)
{
    public async Task<LiquorWarehouseResponse[]> WarehousesAsync(CancellationToken ct) => await db.Warehouses.AsNoTracking().Where(w => w.TenantId == tenant.TenantId)
        .Join(db.Locations.Where(l => l.TenantId == tenant.TenantId), w => w.LocationId, l => l.Id, (w, l) => new { Warehouse = w, Location = l })
        .OrderBy(x => x.Location.Name).ThenBy(x => x.Warehouse.Name).Select(x => new LiquorWarehouseResponse(x.Warehouse.Id, x.Location.Id, x.Location.OrganizationId, x.Location.Name + " / " + x.Warehouse.Name)).ToArrayAsync(ct);

    public async Task<LiquorItemResponse[]> ItemsAsync(CancellationToken ct) => await db.LiquorProducts.AsNoTracking().Where(p => p.TenantId == tenant.TenantId)
        .Join(db.Products.Where(p => p.TenantId == tenant.TenantId), p => p.ProductId, i => i.Id, (p, i) => new { Profile = p, Product = i })
        .OrderBy(x => x.Product.Name).Select(x => new LiquorItemResponse(x.Product.Id, x.Product.Name, x.Product.Sku, x.Profile.Brand, x.Profile.Manufacturer, x.Profile.LiquorClass, x.Profile.BottleMl, x.Profile.PackSize, x.Profile.ExciseCode, x.Profile.Version)).ToArrayAsync(ct);

    public async Task<LiquorItemResponse> SaveProfileAsync(Guid productId, LiquorProfileRequest r, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(r.Brand) || r.Brand.Length > 160 || r.Manufacturer is null || r.Manufacturer.Length > 160 || r.ExciseCode is null || r.ExciseCode.Length > 100 || r.LiquorClass is not ("FL" or "CS") || r.BottleMl is < 1 or > 10000 || r.PackSize is < 1 or > 1000)
            throw RetailTransactions.Invalid("profile", "Choose FL/CS, a brand, bottle size (1-10000 ml) and pack (1-1000). Text fields exceed their limits or are missing.");
        await RetailTransactions.RunAsync(db, async token =>
        {
            await TransactionLocks.LockAsync(db, $"liquor-product:{tenant.TenantId}:{productId}", token);
            var product = await db.Products.SingleOrDefaultAsync(p => p.TenantId == tenant.TenantId && p.Id == productId, token) ?? throw new NotFoundException("Product not found.");
            if (!product.IsActive || !product.IsStockTracked) throw new ConflictException("Liquor profiles require an active stock-tracked product.");
            if (await db.InventoryTransactions.AnyAsync(i => i.TenantId == tenant.TenantId && i.ProductId == productId && i.QuantityDelta != decimal.Truncate(i.QuantityDelta), token) ||
                await db.SaleLines.AnyAsync(l => l.TenantId == tenant.TenantId && l.ProductId == productId && l.Quantity != decimal.Truncate(l.Quantity), token))
                throw new ConflictException("Fractional historical quantities require review before assigning bottle units.");
            var p = await db.LiquorProducts.SingleOrDefaultAsync(p => p.TenantId == tenant.TenantId && p.ProductId == productId, token);
            if (p is null)
            {
                if (r.ExpectedVersion is not null) throw new ConflictException("Profile changed. Refresh.");
                p = new LiquorProduct { Id = Guid.NewGuid(), TenantId = tenant.TenantId, ProductId = productId }; db.LiquorProducts.Add(p);
            }
            else
            {
                if (p.Version != r.ExpectedVersion) throw new ConflictException("Profile changed. Refresh.");
                if ((p.PackSize != r.PackSize || p.BottleMl != r.BottleMl || p.LiquorClass != r.LiquorClass) && await db.InventoryTransactions.AnyAsync(i => i.TenantId == tenant.TenantId && i.ProductId == productId, token))
                    throw new ConflictException("Pack, bottle size and class cannot change after stock history; create a new SKU.");
            }
            p.Brand = r.Brand.Trim(); p.Manufacturer = r.Manufacturer.Trim(); p.LiquorClass = r.LiquorClass; p.PackSize = r.PackSize; p.BottleMl = r.BottleMl; p.ExciseCode = r.ExciseCode.Trim();
            RetailTransactions.Audit(db, tenant, "LiquorProfileSaved", "LiquorProduct", p.Id, Guid.Empty, new { productId, p.Brand, p.Manufacturer, p.LiquorClass, p.BottleMl, p.PackSize, p.ExciseCode });
            return p.Id;
        }, ct);
        return (await ItemsAsync(ct)).Single(p => p.ProductId == productId);
    }

    public async Task<StockDocumentResponse> RecordAsync(StockDocumentRequest r, CancellationToken ct)
    {
        Validate(r);
        var hash = RetailTransactions.Hash(r with { Lines = r.Lines.OrderBy(l => l.ProductId).ToArray() });
        var result = await RetailTransactions.RunAsync(db, async token =>
        {
            await TransactionLocks.LockAsync(db, $"liquor-command:{tenant.TenantId}:{r.ClientGeneratedId}", token);
            var replay = await db.LiquorStockDocuments.SingleOrDefaultAsync(d => d.TenantId == tenant.TenantId && d.ClientGeneratedId == r.ClientGeneratedId, token);
            if (replay is not null)
            {
                if (replay.RequestHash != hash) throw new ConflictException("Command UUID was used with another payload.");
                return (Id: replay.Id, Replay: true);
            }
            var terminal = await db.Terminals.SingleOrDefaultAsync(t => t.TenantId == tenant.TenantId && t.Id == r.TerminalId && t.Status == TerminalStatus.Active, token) ?? throw new NotFoundException("Active terminal not found.");
            var warehouses = await WarehousesAsync(token);
            var source = warehouses.SingleOrDefault(w => w.Id == r.WarehouseId) ?? throw new NotFoundException("Warehouse not found.");
            if (terminal.LocationId != source.LocationId) throw new ConflictException("Select a terminal at the source/receiving location.");
            if (r.DestinationWarehouseId is { } destination)
            {
                var target = warehouses.SingleOrDefault(w => w.Id == destination) ?? throw new NotFoundException("Destination warehouse not found.");
                if (target.OrganizationId != source.OrganizationId) throw new ConflictException("Cross-company transfers require a separate reviewed workflow.");
            }
            // Use the same warehouse/product ordering as checkout and adjustments.
            foreach (var warehouse in new[] { r.WarehouseId, r.DestinationWarehouseId ?? r.WarehouseId }.Distinct().Order())
                foreach (var line in r.Lines.OrderBy(l => l.ProductId)) await TransactionLocks.StockAsync(db, tenant.TenantId, warehouse, line.ProductId, token);
            var id = Guid.NewGuid();
            // Historical receipts have a date but no time; current-day postings can retain their actual time.
            var now = DateTimeOffset.UtcNow;
            var occurredAt = r.BusinessDate == DateOnly.FromDateTime(now.UtcDateTime)
                ? now
                : new DateTimeOffset(r.BusinessDate.ToDateTime(TimeOnly.MinValue), TimeSpan.Zero);
            var doc = new LiquorStockDocument { Id = id, TenantId = tenant.TenantId, TerminalId = r.TerminalId, ClientGeneratedId = r.ClientGeneratedId, RequestHash = hash,
                Kind = r.Kind, Number = $"L-{id:N}", WarehouseId = r.WarehouseId, DestinationWarehouseId = r.DestinationWarehouseId, BusinessDate = r.BusinessDate,
                FinancialYearStart = r.FinancialYearStart, FinancialYearEnd = r.FinancialYearEnd, Supplier = r.Supplier.Trim(), Invoice = r.Invoice.Trim(), TransportPass = r.TransportPass.Trim(), Reason = r.Reason.Trim(), ActorUserId = tenant.UserId };
            db.LiquorStockDocuments.Add(doc);
            foreach (var line in r.Lines.OrderBy(l => l.ProductId))
            {
                await TransactionLocks.LockAsync(db, $"liquor-product:{tenant.TenantId}:{line.ProductId}", token);
                var profile = await db.LiquorProducts.AsNoTracking().SingleOrDefaultAsync(p => p.TenantId == tenant.TenantId && p.ProductId == line.ProductId, token) ?? throw new NotFoundException("Liquor profile not found.");
                var product = await db.Products.AsNoTracking().SingleAsync(p => p.TenantId == tenant.TenantId && p.Id == line.ProductId, token);
                if (!product.IsActive || !product.IsStockTracked) throw new ConflictException("Product is inactive or not stock tracked.");
                var bottles = BottleQuantity.Total(profile.PackSize, line.Cases, line.Loose, line.Free);
                if (bottles <= 0) throw RetailTransactions.Invalid("quantity", "A positive bottle quantity is required.");
                if (r.Kind != "PurchaseReceipt")
                {
                    var available = await db.InventoryTransactions.Where(i => i.TenantId == tenant.TenantId && i.WarehouseId == r.WarehouseId && i.ProductId == line.ProductId).SumAsync(i => (decimal?)i.QuantityDelta, token) ?? 0;
                    var end = new DateTimeOffset(r.BusinessDate.AddDays(1).ToDateTime(TimeOnly.MinValue), TimeSpan.Zero);
                    var atDate = await db.InventoryTransactions.Where(i => i.TenantId == tenant.TenantId && i.WarehouseId == r.WarehouseId && i.ProductId == line.ProductId && i.OccurredAtUtc < end).SumAsync(i => (decimal?)i.QuantityDelta, token) ?? 0;
                    // Backdated issues can invalidate intervening historical balances. Require current-day issues until period locks exist.
                    if (available < bottles || atDate < bottles) throw new ConflictException("Insufficient stock.");
                }
                db.LiquorStockLines.Add(new LiquorStockLine { Id = Guid.NewGuid(), TenantId = tenant.TenantId, DocumentId = id, ProductId = line.ProductId, ProductName = product.Name,
                    Brand = profile.Brand, LiquorClass = profile.LiquorClass, ExciseCode = profile.ExciseCode, BottleMl = profile.BottleMl, PackSize = profile.PackSize, Cases = line.Cases, Loose = line.Loose, Free = line.Free, Bottles = bottles });
                AddMovement(r.Kind == "PurchaseReceipt" ? Movement.PurchaseReceipt : r.Kind == "Transfer" ? Movement.TransferOut : Movement.Damage, source, r.Kind == "PurchaseReceipt" ? bottles : -bottles);
                if (r.Kind == "Transfer") AddMovement(Movement.TransferIn, warehouses.Single(w => w.Id == r.DestinationWarehouseId), bottles);
                void AddMovement(Movement type, LiquorWarehouseResponse warehouse, decimal delta) => db.InventoryTransactions.Add(new InventoryTransaction { Id = Guid.NewGuid(), TenantId = tenant.TenantId,
                    LocationId = warehouse.LocationId, WarehouseId = warehouse.Id, ProductId = line.ProductId, Type = type, QuantityDelta = delta, SourceDocumentType = "LiquorStockDocument", SourceDocumentId = id,
                    OccurredAtUtc = occurredAt, CreatedByUserId = tenant.UserId });
            }
            RetailTransactions.Audit(db, tenant, "LiquorStockRecorded", "LiquorStockDocument", id, r.TerminalId, r);
            return (Id: id, Replay: false);
        }, ct, ex => ex is DbUpdateException { InnerException: Npgsql.PostgresException
            { SqlState: "23505", ConstraintName: "IX_liquor_stock_documents_TenantId_ClientGeneratedId" } });
        return await LoadAsync(result.Id, result.Replay, ct);
    }

    public async Task<StockDocumentResponse[]> DocumentsAsync(CancellationToken ct)
    {
        var ids = await db.LiquorStockDocuments.AsNoTracking().Where(d => d.TenantId == tenant.TenantId).OrderByDescending(d => d.CreatedAtUtc).ThenBy(d => d.Id).Take(50).Select(d => d.Id).ToArrayAsync(ct);
        var result = new List<StockDocumentResponse>(); foreach (var id in ids) result.Add(await LoadAsync(id, false, ct)); return result.ToArray();
    }

    public async Task<StockBookRow[]> StockBookAsync(Guid warehouseId, DateOnly from, DateOnly to, CancellationToken ct)
    {
        if (from > to || to.DayNumber - from.DayNumber > 366 || to.Year > 9998) throw RetailTransactions.Invalid("dates", "Select an ordered range of at most 367 days.");
        if (!(await WarehousesAsync(ct)).Any(w => w.Id == warehouseId)) throw new NotFoundException("Warehouse not found.");
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var items = await ItemsAsync(ct); var ids = items.Select(i => i.ProductId).ToArray();
        var start = new DateTimeOffset(from.ToDateTime(TimeOnly.MinValue), TimeSpan.Zero); var end = new DateTimeOffset(to.AddDays(1).ToDateTime(TimeOnly.MinValue), TimeSpan.Zero);
        var entries = await db.InventoryTransactions.AsNoTracking().Where(i => i.TenantId == tenant.TenantId && i.WarehouseId == warehouseId && ids.Contains(i.ProductId) && i.OccurredAtUtc < end)
            .GroupBy(i => new { i.ProductId, Before = i.OccurredAtUtc < start, i.Type }).Select(g => new { g.Key.ProductId, g.Key.Before, g.Key.Type, Qty = g.Sum(i => i.QuantityDelta) }).ToArrayAsync(ct);
        var rows = items.Select(p =>
        {
            var own = entries.Where(e => e.ProductId == p.ProductId).ToArray(); var opening = own.Where(e => e.Before).Sum(e => e.Qty);
            decimal Sum(Movement kind) => own.Where(e => !e.Before && e.Type == kind).Sum(e => e.Qty);
            var receipt = Sum(Movement.PurchaseReceipt); var sale = -Sum(Movement.Sale); var returns = Sum(Movement.SaleReturn); var incoming = Sum(Movement.TransferIn); var outgoing = -Sum(Movement.TransferOut); var damage = -Sum(Movement.Damage);
            var other = own.Where(e => !e.Before && e.Type is not (Movement.PurchaseReceipt or Movement.Sale or Movement.SaleReturn or Movement.TransferIn or Movement.TransferOut or Movement.Damage)).Sum(e => e.Qty);
            return new StockBookRow(p.ProductId, p.ProductName, p.Brand, p.LiquorClass, p.BottleMl, p.PackSize, opening, receipt, sale, returns, incoming, outgoing, damage, other, opening + receipt - sale + returns + incoming - outgoing - damage + other);
        }).ToArray();
        await tx.CommitAsync(ct); return rows;
    }

    private async Task<StockDocumentResponse> LoadAsync(Guid id, bool replay, CancellationToken ct)
    {
        var d = await db.LiquorStockDocuments.AsNoTracking().SingleAsync(d => d.TenantId == tenant.TenantId && d.Id == id, ct);
        var lines = await db.LiquorStockLines.AsNoTracking().Where(l => l.TenantId == tenant.TenantId && l.DocumentId == id).OrderBy(l => l.ProductName).Select(l => new StockLineResponse(l.ProductId, l.ProductName, l.PackSize, l.Cases, l.Loose, l.Free, l.Bottles)).ToArrayAsync(ct);
        return new(d.Id, d.Number, d.Kind, d.WarehouseId, d.DestinationWarehouseId, d.BusinessDate, d.FinancialYearStart, d.FinancialYearEnd, d.Supplier, d.Invoice, d.TransportPass, d.Reason, lines, replay);
    }
    private static void Validate(StockDocumentRequest r)
    {
        RetailTransactions.Reason(r.Reason);
        if (r.ClientGeneratedId == Guid.Empty || r.Kind is not ("PurchaseReceipt" or "Transfer" or "Breakage") || r.Lines is null || r.Lines.Length is < 1 or > 100 || r.Lines.Any(l => l is null) || r.Lines.GroupBy(l => l.ProductId).Any(g => g.Count() > 1)) throw RetailTransactions.Invalid("document", "Choose a supported document, permanent UUID and distinct lines (1-100).");
        if (r.BusinessDate > DateOnly.FromDateTime(DateTime.UtcNow) || r.BusinessDate < r.FinancialYearStart || r.BusinessDate > r.FinancialYearEnd || r.FinancialYearStart > r.FinancialYearEnd || r.FinancialYearEnd.DayNumber - r.FinancialYearStart.DayNumber > 366 || r.BusinessDate.Year > 9998)
            throw RetailTransactions.Invalid("businessDate", "Date must be within the selected year and not in the future (UTC).");
        if (r.Kind != "PurchaseReceipt" && r.BusinessDate != DateOnly.FromDateTime(DateTime.UtcNow)) throw RetailTransactions.Invalid("businessDate", "Transfers/breakage must use today until historical period locking is implemented.");
        if ((r.Kind == "Transfer") != r.DestinationWarehouseId.HasValue || r.DestinationWarehouseId == r.WarehouseId) throw RetailTransactions.Invalid("destination", "Only transfers require a different destination warehouse.");
        if (r.Supplier is null || r.Supplier.Length > 160 || r.Invoice is null || r.Invoice.Length > 100 || r.TransportPass is null || r.TransportPass.Length > 100 || (r.Kind == "PurchaseReceipt" && (string.IsNullOrWhiteSpace(r.Supplier) || string.IsNullOrWhiteSpace(r.Invoice)))) throw RetailTransactions.Invalid("reference", "Supplier and invoice are required for receipts; reference length exceeded.");
        foreach (var l in r.Lines)
        {
            if (l.Cases is < 0 or > 1000000 || l.Loose is < 0 or > 1000000 || l.Free is < 0 or > 1000000 || (r.Kind != "PurchaseReceipt" && l.Free != 0)) throw RetailTransactions.Invalid("quantity", "Use non-negative whole case/bottle quantities; free bottles apply only to receipts.");
        }
    }
}
