using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Pos.Application.Common;
using Pos.Infrastructure.Persistence;

namespace Pos.Application.Customers;

public sealed record SupplierResponse(Guid Id, string Name, string CompanyName, string? Phone, string Address, decimal OpeningBalance, decimal Outstanding);
public sealed record CreateSupplierRequest(string Name, string CompanyName, string? Phone, string Address, decimal OpeningBalance = 0, string OpeningBalanceDirection = "Credit");

public sealed class SupplierService(CommerceDbContext db, ITenantContext tenant)
{
    public async Task<SupplierResponse[]> ListAsync(CancellationToken ct)
    {
        var suppliers = await db.Suppliers.AsNoTracking().Where(s => s.TenantId == tenant.TenantId).OrderBy(s => s.Name).ToArrayAsync(ct);
        var balances = await db.PurchaseReceipts.AsNoTracking().Where(p => p.TenantId == tenant.TenantId)
            .GroupBy(p => p.SupplierName.ToLower())
            .Select(g => new { Name = g.Key, Balance = g.Sum(p => p.GrandTotal - p.PaidAmount) })
            .ToDictionaryAsync(x => x.Name, x => x.Balance, ct);
        var credits = await db.SupplierPayments.AsNoTracking().Where(p => p.TenantId == tenant.TenantId && p.Method == "CreditNote")
            .GroupBy(p => p.SupplierName.ToLower()).Select(g => new { Name = g.Key, Amount = g.Sum(p => p.Amount) })
            .ToDictionaryAsync(x => x.Name, x => x.Amount, ct);
        return suppliers.Select(s => new SupplierResponse(s.Id, s.Name, s.CompanyName, s.Phone, s.Address, s.OpeningBalance,
            s.OpeningBalance + balances.GetValueOrDefault(s.Name.ToLower()) + credits.GetValueOrDefault(s.Name.ToLower()))).ToArray();
    }

    public async Task<SupplierResponse> CreateAsync(CreateSupplierRequest request, CancellationToken ct)
    {
        var name = request.Name?.Trim() ?? "";
        if (string.IsNullOrWhiteSpace(name) || name.Length > 160 || (request.CompanyName?.Length ?? 0) > 180 || (request.Address?.Length ?? 0) > 500 || (request.Phone?.Length ?? 0) > 32 || request.OpeningBalance < 0 || request.OpeningBalance != decimal.Round(request.OpeningBalance, 2) || request.OpeningBalanceDirection is not ("Debit" or "Credit"))
            throw new AppValidationException(new Dictionary<string, string[]> { ["supplier"] = ["Enter a supplier name and valid contact and opening balance details."] });
        if (await db.Suppliers.AnyAsync(s => s.TenantId == tenant.TenantId && s.Name.ToLower() == name.ToLower(), ct))
            throw new ConflictException("A supplier with this name already exists. Use a distinct name.");
        var supplier = new Supplier
        {
            Id = Guid.NewGuid(), TenantId = tenant.TenantId, Name = name, CompanyName = request.CompanyName?.Trim() ?? "",
            Phone = string.IsNullOrWhiteSpace(request.Phone) ? null : request.Phone.Trim(), Address = request.Address?.Trim() ?? "",
            OpeningBalance = request.OpeningBalanceDirection == "Debit" ? -request.OpeningBalance : request.OpeningBalance
        };
        db.Suppliers.Add(supplier);
        db.AuditLogs.Add(new AuditLog { Id = Guid.NewGuid(), TenantId = tenant.TenantId, ActorUserId = tenant.UserId, Action = "SupplierCreated", EntityName = "Supplier", EntityId = supplier.Id, OccurredAtUtc = DateTimeOffset.UtcNow, AfterJson = JsonSerializer.Serialize(supplier) });
        db.OutboxEvents.Add(new OutboxEvent { Id = Guid.NewGuid(), TenantId = tenant.TenantId, EventType = "SupplierCreated", PayloadJson = JsonSerializer.Serialize(supplier), OccurredAtUtc = DateTimeOffset.UtcNow });
        await db.SaveChangesAsync(ct);
        return new SupplierResponse(supplier.Id, supplier.Name, supplier.CompanyName, supplier.Phone, supplier.Address, supplier.OpeningBalance, supplier.OpeningBalance);
    }
}
