using Pos.Domain.Inventory;

namespace Pos.Application.Inventory;

public sealed record StockBalanceResponse(Guid WarehouseId, string WarehouseName, Guid ProductId, string ProductName, string Sku, string Brand, string CategoryName, string ItemType, string UnitOfMeasure, decimal QuantityOnHand, Guid CategoryId);
public sealed record OpeningStockRequest(Guid LocationId, Guid WarehouseId, Guid ProductId, decimal Quantity, decimal? UnitCost);
public sealed record StockAdjustmentRequest(Guid LocationId, Guid WarehouseId, Guid ProductId, decimal Quantity, decimal? UnitCost, InventoryTransactionType Type, string? Reason, Guid? ClientGeneratedId = null);
public sealed record InventoryTransactionResponse(Guid Id, Guid LocationId, Guid WarehouseId, Guid ProductId, InventoryTransactionType Type, decimal QuantityDelta, decimal? UnitCost);

public sealed record InventoryWarehouseResponse(Guid Id, Guid LocationId, string LocationName, string Name, string Code);
public sealed record StockTransferRequest(Guid ClientGeneratedId, Guid ProductId, Guid FromWarehouseId, Guid ToWarehouseId, decimal Quantity, decimal? UnitCost, string? Reason);
public sealed record StockTransferResponse(Guid Id, Guid ProductId, Guid FromWarehouseId, Guid ToWarehouseId, decimal Quantity, DateTimeOffset CreatedAtUtc, bool IdempotentReplay);

public sealed record StockCountRequest(Guid ClientGeneratedId, Guid ProductId, Guid WarehouseId, decimal CountedQuantity, string Reason);
public sealed record StockCountResponse(Guid Id, Guid ProductId, Guid WarehouseId, decimal PreviousQuantity, decimal CountedQuantity, decimal Adjustment, DateTimeOffset CreatedAtUtc, bool IdempotentReplay);
public sealed record StockCountAuditPayload(StockCountRequest Request, decimal PreviousQuantity, decimal Adjustment);

public sealed record InventoryMovementReportEntry(Guid Id, DateTimeOffset OccurredAtUtc, Guid ProductId, string ProductName, string Sku, string Brand, string CategoryName, string ItemType, Guid CategoryId, string UnitOfMeasure, Guid WarehouseId, string WarehouseName, InventoryTransactionType Type, decimal QuantityDelta, decimal? UnitCost, string? SourceDocumentType, Guid? SourceDocumentId);
