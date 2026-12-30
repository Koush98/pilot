namespace Pos.Application.Customers;

public sealed record CustomerResponse(Guid Id, string DisplayName, string? Phone, string? Email, string? Gstin, string? StateCode, decimal CreditLimit, bool IsWalkIn, string BusinessName = "", string Address = "", decimal OpeningDebit = 0, bool IsActive = true);
public sealed record CustomerOptionResponse(Guid Id, string DisplayName, string? Phone, bool IsWalkIn);
public sealed record CreateCustomerRequest(string DisplayName, string? Phone, string? Email, string? Gstin, string? StateCode, decimal CreditLimit, string BusinessName = "", string Address = "", decimal OpeningBalance = 0, string OpeningBalanceDirection = "Debit");
public sealed record UpdateCustomerRequest(string DisplayName, string? Phone, string? Email, string? Gstin, string? StateCode, string BusinessName = "", string Address = "", decimal OpeningDebit = 0);
