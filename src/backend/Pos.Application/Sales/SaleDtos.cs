using Pos.Domain.Sales;

namespace Pos.Application.Sales;

public sealed record CompleteSaleLineRequest(Guid ProductId, decimal Quantity, decimal DiscountAmount, decimal? UnitPrice = null, decimal? PackageQuantity = null, decimal? ExpectedPackageFactor = null);
public sealed record CompleteSalePaymentRequest(PaymentMethod Method, decimal Amount, decimal? AmountTendered, string? Reference);
public sealed record CompleteSaleRequest(Guid LocationId, Guid TerminalId, Guid? CustomerId, Guid ClientGeneratedId, IReadOnlyList<CompleteSaleLineRequest> Lines, IReadOnlyList<CompleteSalePaymentRequest> Payments, decimal? ExpectedGrandTotal = null);
public sealed record HoldSaleRequest(Guid LocationId, Guid TerminalId, Guid? CustomerId, Guid ClientGeneratedId, IReadOnlyList<CompleteSaleLineRequest> Lines, SaleStatus Status = SaleStatus.Held);
public sealed record CompleteHeldSaleRequest(IReadOnlyList<CompleteSalePaymentRequest> Payments);
public sealed record PaymentResponse(Guid Id, PaymentMethod Method, decimal Amount, decimal AmountDue, decimal AmountTendered, decimal ChangeDue, string Currency, PaymentStatus Status, string? Reference);
public sealed record SaleLineResponse(Guid Id, Guid ProductId, string ProductName, string Sku, string? Barcode, decimal Quantity, decimal UnitPrice, decimal DiscountAmount, decimal TaxableAmount, decimal TaxRate, decimal TaxAmount, decimal CgstAmount, decimal SgstAmount, decimal IgstAmount, decimal LineTotal, string? HsnSac = null, decimal? PackageQuantity = null, decimal? PackageFactor = null);
public sealed record ReceiptHeader(string BusinessName, string LegalName, string LocationName, string? Address, string? Gstin, string TerminalName, string CashierName, string CustomerName);
public sealed record SaleResponse(Guid Id, Guid LocationId, Guid TerminalId, Guid? CustomerId, string InvoiceNumber, SaleStatus Status, string Currency, decimal Subtotal, decimal DiscountTotal, decimal TaxTotal, decimal GrandTotal, Guid ClientGeneratedId, DateTimeOffset? CompletedAtUtc, SyncStatus SyncStatus, IReadOnlyList<SaleLineResponse> Lines, IReadOnlyList<PaymentResponse> Payments, bool IdempotentReplay, ReceiptHeader? Receipt = null, DateTimeOffset? CreatedAtUtc = null);
