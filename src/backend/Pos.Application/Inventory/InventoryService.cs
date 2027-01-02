using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Pos.Application.Common;
using Pos.Infrastructure.Persistence;
using InventoryTransactionType = Pos.Domain.Inventory.InventoryTransactionType;
using InventoryTransactionEntity = Pos.Infrastructure.Persistence.InventoryTransaction;

namespace Pos.Application.Inventory;

public sealed class InventoryService
{
    private readonly CommerceDbContext _db;
    private async Task ValidateBottleQuantityAsync(Guid productId, decimal quantity, CancellationToken ct)
    {
        if (quantity != decimal.Truncate(quantity) && await _db.LiquorProducts.AnyAsync(p => p.TenantId == _tenant.TenantId && p.ProductId == productId, ct))
            throw new AppValidationException(new Dictionary<string, string[]> { ["quantity"] = ["Liquor bottle quantities must be whole numbers."] });
    }
    private readonly ITenantContext _tenant;
    private readonly ILogger<InventoryService> _logger;

    public InventoryService(CommerceDbContext db, ITenantContext tenant, ILogger<InventoryService> logger)
    {
        _db = db;
        _tenant = tenant;
        _logger = logger;
    }

    public async Task<IReadOnlyList<StockBalanceResponse>> BalancesAsync(CancellationToken cancellationToken)
    {
        return await _db.InventoryTransactions
            .AsNoTracking()
            .Where(t => t.TenantId == _tenant.TenantId)
            .GroupBy(t => new { t.WarehouseId, t.ProductId })
            .Select(g => new
            {
                g.Key.WarehouseId,
                g.Key.ProductId,
                QuantityOnHand = g.Sum(x => x.QuantityDelta)
            })
            .Join(_db.Products.AsNoTracking().Where(p => p.TenantId == _tenant.TenantId),
                balance => balance.ProductId,
                product => product.Id,
                (balance, product) => new { balance.WarehouseId, balance.ProductId, ProductName = product.Name, product.Sku, balance.QuantityOnHand, product.CategoryId, product.UnitOfMeasure, product.Brand, product.ItemType })
            .Join(_db.Categories.AsNoTracking().Where(c => c.TenantId == _tenant.TenantId),
                product => product.CategoryId,
                category => category.Id,
                (product, category) => new { product.WarehouseId, product.ProductId, product.ProductName, product.Sku, product.QuantityOnHand, product.CategoryId, product.UnitOfMeasure, product.Brand, product.ItemType, CategoryName = category.Name })
            .Join(_db.Warehouses.AsNoTracking().Where(w => w.TenantId == _tenant.TenantId),
                product => product.WarehouseId,
                warehouse => warehouse.Id,
                (product, warehouse) => new { product.WarehouseId, WarehouseName = warehouse.Name, product.ProductId, product.ProductName, product.Sku, product.QuantityOnHand, product.CategoryId, product.UnitOfMeasure, product.Brand, product.ItemType, product.CategoryName })
            .OrderBy(x => x.ProductName)
            .Select(x => new StockBalanceResponse(x.WarehouseId, x.WarehouseName, x.ProductId, x.ProductName, x.Sku, x.Brand, x.CategoryName, x.ItemType, x.UnitOfMeasure, x.QuantityOnHand, x.CategoryId))
            .ToArrayAsync(cancellationToken);
    }

    public async Task<InventoryWarehouseResponse[]> WarehousesAsync(CancellationToken ct) => await (
        from warehouse in _db.Warehouses.AsNoTracking()
        join location in _db.Locations.AsNoTracking() on new { warehouse.TenantId, LocationId = warehouse.LocationId } equals new { location.TenantId, LocationId = location.Id }
        where warehouse.TenantId == _tenant.TenantId
        orderby location.Name, warehouse.Name
        select new InventoryWarehouseResponse(warehouse.Id, location.Id, location.Name, warehouse.Name, warehouse.Code)
    ).ToArrayAsync(ct);

    public async Task<StockCountResponse> CountAsync(StockCountRequest request, CancellationToken ct)
    {
        var reason = request.Reason?.Trim() ?? "";
        if (request.ClientGeneratedId == Guid.Empty || request.ProductId == Guid.Empty || request.WarehouseId == Guid.Empty)
            throw Pos.Application.Retail.RetailTransactions.Invalid("stockCount", "Choose an item and warehouse.");
        if (request.CountedQuantity < 0 || request.CountedQuantity != decimal.Round(request.CountedQuantity, 3) || reason.Length is < 3 or > 200)
            throw Pos.Application.Retail.RetailTransactions.Invalid("stockCount", "Counted quantity must be zero or more with up to three decimal places, and a reason is required.");
        var normalized = request with { Reason = reason };
        await using var transaction = await _db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable, ct);
        await TransactionLocks.LockAsync(_db, $"stock-count:{_tenant.TenantId}:{request.ClientGeneratedId}", ct);
        var prior = await _db.AuditLogs.AsNoTracking().SingleOrDefaultAsync(x => x.TenantId == _tenant.TenantId && x.Action == "StockCountRecorded" && x.EntityId == request.ClientGeneratedId, ct);
        if (prior is not null)
        {
            var previous = JsonSerializer.Deserialize<StockCountAuditPayload>(prior.AfterJson ?? "{}") ?? throw new ConflictException("Previous stock count record is invalid.");
            if (previous.Request != normalized) throw new ConflictException("Stock count request ID was already used with different details.");
            await transaction.CommitAsync(ct);
            return new StockCountResponse(request.ClientGeneratedId, request.ProductId, request.WarehouseId, previous.PreviousQuantity, request.CountedQuantity, previous.Adjustment, prior.OccurredAtUtc, true);
        }
        await TransactionLocks.StockAsync(_db, _tenant.TenantId, request.WarehouseId, request.ProductId, ct);
        var product = await _db.Products.AsNoTracking().SingleOrDefaultAsync(x => x.TenantId == _tenant.TenantId && x.Id == request.ProductId, ct)
            ?? throw new NotFoundException("Product was not found for this tenant.");
        var warehouse = await _db.Warehouses.AsNoTracking().SingleOrDefaultAsync(x => x.TenantId == _tenant.TenantId && x.Id == request.WarehouseId, ct)
            ?? throw new NotFoundException("Warehouse was not found for this tenant.");
        await ValidateBottleQuantityAsync(product.Id, request.CountedQuantity, ct);
        var previousQuantity = await _db.InventoryTransactions.Where(x => x.TenantId == _tenant.TenantId && x.WarehouseId == warehouse.Id && x.ProductId == product.Id).SumAsync(x => x.QuantityDelta, ct);
        var adjustment = request.CountedQuantity - previousQuantity;
        var now = DateTimeOffset.UtcNow;
        if (adjustment != 0)
        {
            var movement = new InventoryTransactionEntity
            {
                Id = Guid.NewGuid(), TenantId = _tenant.TenantId, LocationId = warehouse.LocationId, WarehouseId = warehouse.Id, ProductId = product.Id,
                Type = adjustment > 0 ? InventoryTransactionType.AdjustmentIncrease : InventoryTransactionType.AdjustmentDecrease,
                QuantityDelta = adjustment, UnitCost = null, SourceDocumentType = "StockCount", SourceDocumentId = request.ClientGeneratedId,
                OccurredAtUtc = now, CreatedByUserId = _tenant.UserId
            };
            _db.InventoryTransactions.Add(movement);
            _db.OutboxEvents.Add(Outbox("StockAdjusted", movement));
        }
        _db.AuditLogs.Add(Audit("StockCountRecorded", "StockCount", request.ClientGeneratedId, new StockCountAuditPayload(normalized, previousQuantity, adjustment)));
        await _db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return new StockCountResponse(request.ClientGeneratedId, product.Id, warehouse.Id, previousQuantity, request.CountedQuantity, adjustment, now, false);
    }

    public async Task<StockTransferResponse> TransferAsync(StockTransferRequest request, CancellationToken ct)
    {
        var reason = request.Reason?.Trim();
        if (request.ClientGeneratedId == Guid.Empty || request.ProductId == Guid.Empty || request.FromWarehouseId == Guid.Empty || request.ToWarehouseId == Guid.Empty || request.FromWarehouseId == request.ToWarehouseId)
            throw Pos.Application.Retail.RetailTransactions.Invalid("transfer", "Choose an item and two different warehouses.");
        if (request.Quantity <= 0 || request.Quantity != decimal.Round(request.Quantity, 3))
            throw Pos.Application.Retail.RetailTransactions.Invalid("quantity", "Transfer quantity must be positive and use at most three decimal places.");
        if (request.UnitCost < 0 || (reason?.Length ?? 0) > 200)
            throw Pos.Application.Retail.RetailTransactions.Invalid("transfer", "Enter a valid unit cost and a reason no longer than 200 characters.");
        var normalized = request with { Reason = reason };
        await using var transaction = await _db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable, ct);
        await TransactionLocks.LockAsync(_db, $"stock-transfer:{_tenant.TenantId}:{request.ClientGeneratedId}", ct);
        var prior = await _db.AuditLogs.AsNoTracking().SingleOrDefaultAsync(x => x.TenantId == _tenant.TenantId && x.Action == "StockTransferred" && x.EntityId == request.ClientGeneratedId, ct);
        if (prior is not null)
        {
            var previous = JsonSerializer.Deserialize<StockTransferRequest>(prior.AfterJson ?? "{}");
            if (previous != normalized) throw new ConflictException("Transfer request ID was already used with different details.");
            await transaction.CommitAsync(ct);
            return new StockTransferResponse(request.ClientGeneratedId, request.ProductId, request.FromWarehouseId, request.ToWarehouseId, request.Quantity, prior.OccurredAtUtc, true);
        }
        foreach (var warehouseId in new[] { request.FromWarehouseId, request.ToWarehouseId }.OrderBy(x => x))
            await TransactionLocks.StockAsync(_db, _tenant.TenantId, warehouseId, request.ProductId, ct);
        var product = await _db.Products.AsNoTracking().SingleOrDefaultAsync(x => x.TenantId == _tenant.TenantId && x.Id == request.ProductId, ct)
            ?? throw new NotFoundException("Product was not found for this tenant.");
        var warehouses = await _db.Warehouses.AsNoTracking().Where(x => x.TenantId == _tenant.TenantId && (x.Id == request.FromWarehouseId || x.Id == request.ToWarehouseId)).ToArrayAsync(ct);
        var source = warehouses.SingleOrDefault(x => x.Id == request.FromWarehouseId) ?? throw new NotFoundException("Source warehouse was not found for this tenant.");
        var destination = warehouses.SingleOrDefault(x => x.Id == request.ToWarehouseId) ?? throw new NotFoundException("Destination warehouse was not found for this tenant.");
        if (!await _db.Locations.AnyAsync(x => x.TenantId == _tenant.TenantId && x.Id == source.LocationId, ct) || !await _db.Locations.AnyAsync(x => x.TenantId == _tenant.TenantId && x.Id == destination.LocationId, ct))
            throw new ForbiddenException("A warehouse location does not belong to this tenant.");
        await ValidateBottleQuantityAsync(product.Id, request.Quantity, ct);
        var available = await _db.InventoryTransactions.Where(x => x.TenantId == _tenant.TenantId && x.WarehouseId == source.Id && x.ProductId == product.Id).SumAsync(x => x.QuantityDelta, ct);
        if (available < request.Quantity) throw new ConflictException($"Insufficient stock in source warehouse. Available {available:0.###}, requested {request.Quantity:0.###}.");
        var now = DateTimeOffset.UtcNow;
        var sourceMovement = new InventoryTransactionEntity { Id = Guid.NewGuid(), TenantId = _tenant.TenantId, LocationId = source.LocationId, WarehouseId = source.Id, ProductId = product.Id, Type = InventoryTransactionType.TransferOut, QuantityDelta = -request.Quantity, UnitCost = request.UnitCost, SourceDocumentType = "StockTransfer", SourceDocumentId = request.ClientGeneratedId, OccurredAtUtc = now, CreatedByUserId = _tenant.UserId };
        var destinationMovement = new InventoryTransactionEntity { Id = Guid.NewGuid(), TenantId = _tenant.TenantId, LocationId = destination.LocationId, WarehouseId = destination.Id, ProductId = product.Id, Type = InventoryTransactionType.TransferIn, QuantityDelta = request.Quantity, UnitCost = request.UnitCost, SourceDocumentType = "StockTransfer", SourceDocumentId = request.ClientGeneratedId, OccurredAtUtc = now, CreatedByUserId = _tenant.UserId };
        _db.InventoryTransactions.AddRange(sourceMovement, destinationMovement);
        _db.AuditLogs.Add(Audit("StockTransferred", "StockTransfer", request.ClientGeneratedId, normalized));
        _db.OutboxEvents.Add(Outbox("StockTransferred", new { TransferId = request.ClientGeneratedId, ProductId = product.Id, FromWarehouseId = source.Id, ToWarehouseId = destination.Id, request.Quantity }));
        await _db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return new StockTransferResponse(request.ClientGeneratedId, product.Id, source.Id, destination.Id, request.Quantity, now, false);
    }

    public async Task<InventoryMovementReportEntry[]> MovementsAsync(DateOnly from, DateOnly to, Guid? warehouseId, Guid? productId, CancellationToken ct)
    {
        if (from == default || to < from || to.DayNumber - from.DayNumber > 366)
            throw new AppValidationException(new Dictionary<string, string[]> { ["period"] = ["Choose a valid stock movement period of up to one year."] });
        var start = new DateTimeOffset(from.ToDateTime(TimeOnly.MinValue), TimeSpan.Zero);
        var end = new DateTimeOffset(to.AddDays(1).ToDateTime(TimeOnly.MinValue), TimeSpan.Zero);
        var query = _db.InventoryTransactions.AsNoTracking().Where(x => x.TenantId == _tenant.TenantId && x.OccurredAtUtc >= start && x.OccurredAtUtc < end);
        if (warehouseId.HasValue) query = query.Where(x => x.WarehouseId == warehouseId.Value);
        if (productId.HasValue) query = query.Where(x => x.ProductId == productId.Value);
        var movements = await query.OrderByDescending(x => x.OccurredAtUtc).ThenBy(x => x.Id).Take(2000).ToArrayAsync(ct);
        if (movements.Length == 0) return [];
        var productIds = movements.Select(x => x.ProductId).Distinct().ToArray();
        var warehouseIds = movements.Select(x => x.WarehouseId).Distinct().ToArray();
        var products = await _db.Products.AsNoTracking().Where(x => x.TenantId == _tenant.TenantId && productIds.Contains(x.Id))
            .Select(x => new { x.Id, x.Name, x.Sku, x.Brand, x.CategoryId, x.ItemType, x.UnitOfMeasure }).ToDictionaryAsync(x => x.Id, ct);
        var categoryIds = products.Values.Select(x => x.CategoryId).Distinct().ToArray();
        var categories = await _db.Categories.AsNoTracking().Where(x => x.TenantId == _tenant.TenantId && categoryIds.Contains(x.Id))
            .Select(x => new { x.Id, x.Name }).ToDictionaryAsync(x => x.Id, ct);
        var warehouses = await _db.Warehouses.AsNoTracking().Where(x => x.TenantId == _tenant.TenantId && warehouseIds.Contains(x.Id))
            .Select(x => new { x.Id, x.Name }).ToDictionaryAsync(x => x.Id, ct);
        return movements.Where(x => products.ContainsKey(x.ProductId) && warehouses.ContainsKey(x.WarehouseId)).Select(x =>
        {
            var product = products[x.ProductId]; var warehouse = warehouses[x.WarehouseId];
            return new InventoryMovementReportEntry(x.Id, x.OccurredAtUtc, product.Id, product.Name, product.Sku, product.Brand, categories.GetValueOrDefault(product.CategoryId)?.Name ?? "", product.ItemType, product.CategoryId, product.UnitOfMeasure, warehouse.Id, warehouse.Name, x.Type, x.QuantityDelta, x.UnitCost, x.SourceDocumentType, x.SourceDocumentId);
        }).ToArray();
    }

    public Task<InventoryTransactionResponse> AddOpeningStockAsync(OpeningStockRequest request, CancellationToken cancellationToken) =>
        Pos.Application.Retail.RetailTransactions.RunAsync(_db, ct => AddOpeningStockOnceAsync(request, ct), cancellationToken);

    private async Task<InventoryTransactionResponse> AddOpeningStockOnceAsync(OpeningStockRequest request, CancellationToken cancellationToken)
    {
        Validate(request);
        await ValidateBottleQuantityAsync(request.ProductId, request.Quantity, cancellationToken);
        var location = await _db.Locations.SingleOrDefaultAsync(l => l.TenantId == _tenant.TenantId && l.Id == request.LocationId, cancellationToken)
            ?? throw new NotFoundException("Location was not found for this tenant.");
        var warehouse = await _db.Warehouses.SingleOrDefaultAsync(w => w.TenantId == _tenant.TenantId && w.Id == request.WarehouseId, cancellationToken)
            ?? throw new NotFoundException("Warehouse was not found for this tenant.");
        var product = await _db.Products.SingleOrDefaultAsync(p => p.TenantId == _tenant.TenantId && p.Id == request.ProductId, cancellationToken)
            ?? throw new NotFoundException("Product was not found for this tenant.");

        if (warehouse.LocationId != location.Id) throw new ForbiddenException("Warehouse does not belong to the requested location.");

        var movement = new InventoryTransactionEntity
        {
            Id = Guid.NewGuid(),
            TenantId = _tenant.TenantId,
            LocationId = location.Id,
            WarehouseId = warehouse.Id,
            ProductId = product.Id,
            Type = InventoryTransactionType.OpeningStock,
            QuantityDelta = request.Quantity,
            UnitCost = request.UnitCost,
            SourceDocumentType = "OpeningStock",
            SourceDocumentId = Guid.NewGuid(),
            OccurredAtUtc = DateTimeOffset.UtcNow,
            CreatedByUserId = _tenant.UserId
        };

        _db.InventoryTransactions.Add(movement);
        _db.AuditLogs.Add(Audit("OpeningStockCreated", "InventoryTransaction", movement.Id, movement));
        _db.OutboxEvents.Add(Outbox("StockAdjusted", movement));
        await _db.SaveChangesAsync(cancellationToken);

        return new InventoryTransactionResponse(movement.Id, movement.LocationId, movement.WarehouseId, movement.ProductId, movement.Type, movement.QuantityDelta, movement.UnitCost);
    }

    public async Task<InventoryTransactionResponse> AdjustAsync(StockAdjustmentRequest request, CancellationToken cancellationToken)
    {
        for (var attempt = 1; attempt <= 5; attempt++)
        {
            try { return await AdjustOnceAsync(request, cancellationToken); }
            catch (Exception ex) when (DatabaseConcurrency.IsSerializationFailure(ex))
            {
                _logger.LogWarning(ex, "Inventory adjustment concurrency failure. Attempt {Attempt}. TenantId={TenantId} ProductId={ProductId}", attempt, _tenant.TenantId, request.ProductId);
                if (attempt == 5) throw new ConflictException("Stock changed concurrently. Please retry the adjustment.");
                _db.ChangeTracker.Clear();
                await Task.Delay(TimeSpan.FromMilliseconds(Random.Shared.Next(150, 350) * (1 << (attempt - 1))), cancellationToken);
            }
        }
        throw new ConflictException("Stock changed concurrently. Please retry the adjustment.");
    }

    private async Task<InventoryTransactionResponse> AdjustOnceAsync(StockAdjustmentRequest request, CancellationToken cancellationToken)
    {
        Validate(request);
        // All stock-decreasing writers must participate in PostgreSQL's serializable conflict detection.
        await using var transaction = await _db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable, cancellationToken);
        if (request.ClientGeneratedId is Guid commandId)
        {
            if (commandId == Guid.Empty) throw new ConflictException("Adjustment request ID is invalid.");
            await TransactionLocks.LockAsync(_db, $"stock-adjustment:{_tenant.TenantId}:{commandId}", cancellationToken);
            var matches = await _db.InventoryTransactions.AsNoTracking().Where(x => x.TenantId == _tenant.TenantId && x.SourceDocumentId == commandId).Take(2).ToArrayAsync(cancellationToken);
            if (matches.Length > 1) throw new ConflictException("Adjustment request ID was already used by another operation.");
            var previous = matches.SingleOrDefault();
            if (previous is not null)
            {
                var reason = string.IsNullOrWhiteSpace(request.Reason) ? "ManualAdjustment" : request.Reason.Trim();
                var expectedDelta = request.Type == InventoryTransactionType.AdjustmentIncrease ? request.Quantity : -request.Quantity;
                if (previous.LocationId != request.LocationId || previous.WarehouseId != request.WarehouseId || previous.ProductId != request.ProductId || previous.Type != request.Type || previous.QuantityDelta != expectedDelta || previous.UnitCost != request.UnitCost || previous.SourceDocumentType != reason)
                    throw new ConflictException("Adjustment request ID was already used with different details.");
                await transaction.CommitAsync(cancellationToken);
                return new InventoryTransactionResponse(previous.Id, previous.LocationId, previous.WarehouseId, previous.ProductId, previous.Type, previous.QuantityDelta, previous.UnitCost);
            }
        }
        await ValidateBottleQuantityAsync(request.ProductId, request.Quantity, cancellationToken);
        await TransactionLocks.StockAsync(_db, _tenant.TenantId, request.WarehouseId, request.ProductId, cancellationToken);
        var location = await _db.Locations.SingleOrDefaultAsync(l => l.TenantId == _tenant.TenantId && l.Id == request.LocationId, cancellationToken)
            ?? throw new NotFoundException("Location was not found for this tenant.");
        var warehouse = await _db.Warehouses.SingleOrDefaultAsync(w => w.TenantId == _tenant.TenantId && w.Id == request.WarehouseId, cancellationToken)
            ?? throw new NotFoundException("Warehouse was not found for this tenant.");
        var product = await _db.Products.SingleOrDefaultAsync(p => p.TenantId == _tenant.TenantId && p.Id == request.ProductId, cancellationToken)
            ?? throw new NotFoundException("Product was not found for this tenant.");

        if (warehouse.LocationId != location.Id) throw new ForbiddenException("Warehouse does not belong to the requested location.");

        var delta = request.Type == InventoryTransactionType.AdjustmentIncrease ? request.Quantity : -request.Quantity;
        if (delta < 0)
        {
            var available = await _db.InventoryTransactions
                .Where(t => t.TenantId == _tenant.TenantId && t.WarehouseId == warehouse.Id && t.ProductId == product.Id)
                .SumAsync(t => t.QuantityDelta, cancellationToken);
            if (available < request.Quantity) throw new ConflictException("Insufficient stock for inventory adjustment.");
        }

        var movement = new InventoryTransactionEntity
        {
            Id = Guid.NewGuid(),
            TenantId = _tenant.TenantId,
            LocationId = location.Id,
            WarehouseId = warehouse.Id,
            ProductId = product.Id,
            Type = request.Type,
            QuantityDelta = delta,
            UnitCost = request.UnitCost,
            SourceDocumentType = string.IsNullOrWhiteSpace(request.Reason) ? "ManualAdjustment" : request.Reason.Trim(),
            SourceDocumentId = request.ClientGeneratedId ?? Guid.NewGuid(),
            OccurredAtUtc = DateTimeOffset.UtcNow,
            CreatedByUserId = _tenant.UserId
        };

        _db.InventoryTransactions.Add(movement);
        _db.AuditLogs.Add(Audit("StockAdjusted", "InventoryTransaction", movement.Id, movement));
        _db.OutboxEvents.Add(Outbox("StockAdjusted", movement));
        await _db.SaveChangesAsync(cancellationToken);

        await transaction.CommitAsync(cancellationToken);

        return new InventoryTransactionResponse(movement.Id, movement.LocationId, movement.WarehouseId, movement.ProductId, movement.Type, movement.QuantityDelta, movement.UnitCost);
    }

    private static void Validate(OpeningStockRequest request)
    {
        var errors = new Dictionary<string, string[]>();
        if (request.Quantity <= 0) errors["quantity"] = ["Opening quantity must be greater than zero."];
        if (request.Quantity != decimal.Round(request.Quantity, 3)) errors["quantity"] = ["Quantities support at most three decimal places."];
        if (request.UnitCost < 0) errors["unitCost"] = ["Unit cost cannot be negative."];
        if (errors.Count > 0) throw new AppValidationException(errors);
    }

    private static void Validate(StockAdjustmentRequest request)
    {
        var errors = new Dictionary<string, string[]>();
        if (request.Reason?.Trim().Length > 80) errors["reason"] = ["Reason must be 80 characters or fewer."];
        if (request.Quantity <= 0) errors["quantity"] = ["Adjustment quantity must be greater than zero."];
        if (request.Quantity != decimal.Round(request.Quantity, 3)) errors["quantity"] = ["Quantities support at most three decimal places."];
        if (request.UnitCost < 0) errors["unitCost"] = ["Unit cost cannot be negative."];
        if (request.Type is not (InventoryTransactionType.AdjustmentIncrease or InventoryTransactionType.AdjustmentDecrease or InventoryTransactionType.Damage))
        {
            errors["type"] = ["Only AdjustmentIncrease, AdjustmentDecrease, and Damage are supported for manual adjustments."];
        }
        if (errors.Count > 0) throw new AppValidationException(errors);
    }

    private AuditLog Audit(string action, string entityName, Guid entityId, object after) => new()
    {
        Id = Guid.NewGuid(),
        TenantId = _tenant.TenantId,
        ActorUserId = _tenant.UserId,
        Action = action,
        EntityName = entityName,
        EntityId = entityId,
        OccurredAtUtc = DateTimeOffset.UtcNow,
        AfterJson = JsonSerializer.Serialize(after)
    };

    private OutboxEvent Outbox(string eventType, object payload) => new()
    {
        Id = Guid.NewGuid(),
        TenantId = _tenant.TenantId,
        EventType = eventType,
        PayloadJson = JsonSerializer.Serialize(payload),
        OccurredAtUtc = DateTimeOffset.UtcNow
    };
}
