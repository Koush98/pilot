using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Pos.Application.Common;
using Pos.Infrastructure.Persistence;

namespace Pos.Application.Customers;

public sealed class CustomerService
{
    private readonly CommerceDbContext _db;
    private readonly ITenantContext _tenant;

    public CustomerService(CommerceDbContext db, ITenantContext tenant)
    {
        _db = db;
        _tenant = tenant;
    }

    public async Task<IReadOnlyList<CustomerResponse>> ListAsync(string? q, CancellationToken cancellationToken)
    {
        var query = _db.Customers.AsNoTracking().Where(c => c.TenantId == _tenant.TenantId);
        if (!string.IsNullOrWhiteSpace(q))
        {
            var needle = q.Trim().ToLowerInvariant();
            query = query.Where(c => c.DisplayName.ToLower().Contains(needle) || (c.Phone != null && c.Phone.Contains(needle)));
        }

        return await query.OrderBy(c => c.DisplayName).Select(c => ToResponse(c)).ToArrayAsync(cancellationToken);
    }

    public async Task<CustomerResponse> CreateAsync(CreateCustomerRequest request, CancellationToken cancellationToken)
    {
        Validate(request);
        var customer = new Customer
        {
            Id = Guid.NewGuid(),
            TenantId = _tenant.TenantId,
            DisplayName = request.DisplayName.Trim(),
            BusinessName = request.BusinessName?.Trim() ?? "",
            Address = request.Address?.Trim() ?? "",
            Phone = string.IsNullOrWhiteSpace(request.Phone) ? null : request.Phone.Trim(),
            Email = string.IsNullOrWhiteSpace(request.Email) ? null : request.Email.Trim(),
            Gstin = string.IsNullOrWhiteSpace(request.Gstin) ? null : request.Gstin.Trim().ToUpperInvariant(),
            StateCode = string.IsNullOrWhiteSpace(request.StateCode) ? null : request.StateCode.Trim(),
            CreditLimit = request.CreditLimit,
            IsWalkIn = false
        };

        _db.Customers.Add(customer);
        if (request.OpeningBalance > 0)
        {
            _db.CustomerAccountEntries.Add(new CustomerAccountEntry
            {
                Id = Guid.NewGuid(), TenantId = _tenant.TenantId, ClientGeneratedId = Guid.NewGuid(), CustomerId = customer.Id,
                Kind = "OpeningBalance", Amount = request.OpeningBalanceDirection == "Credit" ? -request.OpeningBalance : request.OpeningBalance,
                Reference = "Opening balance", OccurredAtUtc = DateTimeOffset.UtcNow, CreatedByUserId = _tenant.UserId
            });
        }
        _db.AuditLogs.Add(Audit("CustomerCreated", "Customer", customer.Id, customer));
        _db.OutboxEvents.Add(Outbox("CustomerCreated", customer));
        await _db.SaveChangesAsync(cancellationToken);
        return ToResponse(customer);
    }

    private static CustomerResponse ToResponse(Customer c) => new(c.Id, c.DisplayName, c.Phone, c.Email, c.Gstin, c.StateCode, c.CreditLimit, c.IsWalkIn, c.BusinessName, c.Address);

    private static void Validate(CreateCustomerRequest request)
    {
        var errors = new Dictionary<string, string[]>();
        if (string.IsNullOrWhiteSpace(request.DisplayName)) errors["displayName"] = ["Display name is required."];
        if (request.CreditLimit < 0) errors["creditLimit"] = ["Credit limit cannot be negative."];
        if (request.OpeningBalance < 0 || request.OpeningBalance != decimal.Round(request.OpeningBalance, 2)) errors["openingBalance"] = ["Opening balance must be a non-negative amount with at most two decimal places."];
        if (request.OpeningBalanceDirection is not ("Debit" or "Credit")) errors["openingBalanceDirection"] = ["Choose debit or credit."];
        if ((request.BusinessName?.Length ?? 0) > 180 || (request.Address?.Length ?? 0) > 500 || (request.Phone?.Length ?? 0) > 32) errors["contact"] = ["Business name, address, or phone is too long."];
        if (!string.IsNullOrWhiteSpace(request.Email) && !request.Email.Contains('@')) errors["email"] = ["Email is invalid."];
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
