namespace Pos.Infrastructure.Persistence;

public sealed class LiquorProduct : TenantEntity
{
    public Guid ProductId { get; set; }
    public string Brand { get; set; } = "";
    public string Manufacturer { get; set; } = "";
    public string LiquorClass { get; set; } = "FL";
    public int BottleMl { get; set; }
    public int PackSize { get; set; }
    public string ExciseCode { get; set; } = "";
}

public sealed class LiquorStockDocument : TenantEntity
{
    public Guid TerminalId { get; set; }
    public Guid ClientGeneratedId { get; set; }
    public string RequestHash { get; set; } = "";
    public string Kind { get; set; } = "";
    public string Number { get; set; } = "";
    public Guid WarehouseId { get; set; }
    public Guid? DestinationWarehouseId { get; set; }
    public DateOnly BusinessDate { get; set; }
    public DateOnly FinancialYearStart { get; set; }
    public DateOnly FinancialYearEnd { get; set; }
    public string Supplier { get; set; } = "";
    public string Invoice { get; set; } = "";
    public string TransportPass { get; set; } = "";
    public string Reason { get; set; } = "";
    public Guid ActorUserId { get; set; }
}

public sealed class LiquorStockLine : TenantEntity
{
    public Guid DocumentId { get; set; }
    public Guid ProductId { get; set; }
    public string ProductName { get; set; } = "";
    public string Brand { get; set; } = "";
    public string LiquorClass { get; set; } = "";
    public string ExciseCode { get; set; } = "";
    public int BottleMl { get; set; }
    public int PackSize { get; set; }
    public int Cases { get; set; }
    public int Loose { get; set; }
    public int Free { get; set; }
    public decimal Bottles { get; set; }
}
