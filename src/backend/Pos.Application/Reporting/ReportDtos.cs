namespace Pos.Application.Reporting;

public sealed record TodayReportResponse(decimal Revenue, int TransactionCount, decimal AverageOrderValue, decimal ItemsSold, IReadOnlyList<PaymentMixResponse> PaymentMix, IReadOnlyList<TopProductResponse> TopSellingProducts, IReadOnlyList<LowStockProductResponse> LowStockProducts, decimal GrossRevenue = 0, decimal RefundTotal = 0, IReadOnlyList<PaymentMixResponse>? RefundMix = null, decimal GrossProfit = 0);
public sealed record PaymentMixResponse(string Method, decimal Amount, int Count);
public sealed record TopProductResponse(Guid ProductId, string ProductName, decimal Quantity, decimal Revenue);
public sealed record LowStockProductResponse(Guid ProductId, string ProductName, decimal QuantityOnHand);
