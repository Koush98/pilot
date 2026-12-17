namespace Pos.Application.Liquor;

public sealed record LiquorProfileRequest(string Brand, string Manufacturer, string LiquorClass, int BottleMl, int PackSize, string ExciseCode, long? ExpectedVersion);
public sealed record LiquorItemResponse(Guid ProductId, string ProductName, string Sku, string Brand, string Manufacturer, string LiquorClass, int BottleMl, int PackSize, string ExciseCode, long Version);
public sealed record LiquorWarehouseResponse(Guid Id, Guid LocationId, Guid OrganizationId, string Name);
public sealed record BottleLineRequest(Guid ProductId, int Cases, int Loose, int Free);
public sealed record StockDocumentRequest(Guid TerminalId, Guid ClientGeneratedId, string Kind, Guid WarehouseId, Guid? DestinationWarehouseId,
    DateOnly BusinessDate, DateOnly FinancialYearStart, DateOnly FinancialYearEnd, string Supplier, string Invoice, string TransportPass, string Reason, BottleLineRequest[] Lines);
public sealed record StockLineResponse(Guid ProductId, string ProductName, int PackSize, int Cases, int Loose, int Free, decimal Bottles);
public sealed record StockDocumentResponse(Guid Id, string Number, string Kind, Guid WarehouseId, Guid? DestinationWarehouseId, DateOnly BusinessDate,
    DateOnly FinancialYearStart, DateOnly FinancialYearEnd, string Supplier, string Invoice, string TransportPass, string Reason, StockLineResponse[] Lines, bool IdempotentReplay);
public sealed record StockBookRow(Guid ProductId, string ProductName, string Brand, string LiquorClass, int BottleMl, int PackSize, decimal Opening,
    decimal Receipts, decimal Sales, decimal Returns, decimal TransferIn, decimal TransferOut, decimal Breakage, decimal Other, decimal Closing);
