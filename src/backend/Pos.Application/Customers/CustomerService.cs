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
        var query = _db.Customers.AsNoTracking().Where(c => c.TenantId == _tenant.TenantId && c.IsActive);
        if (!string.IsNullOrWhiteSpace(q))
        {
            var needle = q.Trim().ToLowerInvariant();
            query = query.Where(c => c.DisplayName.ToLower().Contains(needle) || (c.Phone != null && c.Phone.Contains(needle)));
        }

        var customers = await query.OrderBy(c => c.DisplayName).ToArrayAsync(cancellationToken);
        var ids = customers.Select(c => c.Id).ToArray();
        var openings = await _db.CustomerAccountEntries.AsNoTracking()
            .Where(e => e.TenantId == _tenant.TenantId && ids.Contains(e.CustomerId) && (e.Kind == "OpeningBalance" || e.Kind == "OpeningBalanceAdjustment"))
            .GroupBy(e => e.CustomerId).Select(g => new { CustomerId = g.Key, Amount = g.Sum(e => e.Amount) })
            .ToDictionaryAsync(x => x.CustomerId, x => x.Amount, cancellationToken);
        return customers.Select(c => ToResponse(c, Math.Max(0, openings.GetValueOrDefault(c.Id)))).ToArray();
    }

    public Task<CustomerOptionResponse[]> OptionsAsync(CancellationToken cancellationToken) =>
        _db.Customers.AsNoTracking().Where(c => c.TenantId == _tenant.TenantId && c.IsActive)
            .OrderBy(c => c.DisplayName).Select(c => new CustomerOptionResponse(c.Id, c.DisplayName, c.Phone, c.IsWalkIn))
            .ToArrayAsync(cancellationToken);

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
        return ToResponse(customer, request.OpeningBalanceDirection == "Credit" ? 0 : request.OpeningBalance);
    }

    public async Task<CustomerResponse> UpdateAsync(Guid id, UpdateCustomerRequest request, CancellationToken cancellationToken)
    {
        var customer = await _db.Customers.SingleOrDefaultAsync(c => c.TenantId == _tenant.TenantId && c.Id == id && c.IsActive, cancellationToken)
            ?? throw new NotFoundException("Customer was not found.");
        if (customer.IsWalkIn) throw new ConflictException("The walk-in customer cannot be edited.");
        ValidateUpdate(request);

        customer.DisplayName = request.DisplayName.Trim();
        customer.BusinessName = request.BusinessName?.Trim() ?? "";
        customer.Address = request.Address?.Trim() ?? "";
        customer.Phone = string.IsNullOrWhiteSpace(request.Phone) ? null : request.Phone.Trim();
        customer.Email = string.IsNullOrWhiteSpace(request.Email) ? null : request.Email.Trim();
        customer.Gstin = string.IsNullOrWhiteSpace(request.Gstin) ? null : request.Gstin.Trim().ToUpperInvariant();
        customer.StateCode = string.IsNullOrWhiteSpace(request.StateCode) ? null : request.StateCode.Trim();

        var currentOpening = await _db.CustomerAccountEntries.Where(e => e.TenantId == _tenant.TenantId && e.CustomerId == id && (e.Kind == "OpeningBalance" || e.Kind == "OpeningBalanceAdjustment"))
            .SumAsync(e => (decimal?)e.Amount, cancellationToken) ?? 0m;
        // A legacy opening credit is not editable in the simplified debit-only form.
        var adjustment = currentOpening < 0 && request.OpeningDebit == 0 ? 0 : request.OpeningDebit - currentOpening;
        if (adjustment != 0)
            _db.CustomerAccountEntries.Add(new CustomerAccountEntry { Id = Guid.NewGuid(), TenantId = _tenant.TenantId, ClientGeneratedId = Guid.NewGuid(), CustomerId = id, Kind = "OpeningBalanceAdjustment", Amount = adjustment, Reference = "Opening debit updated", OccurredAtUtc = DateTimeOffset.UtcNow, CreatedByUserId = _tenant.UserId });

        _db.AuditLogs.Add(Audit("CustomerUpdated", "Customer", id, customer));
        _db.OutboxEvents.Add(Outbox("CustomerUpdated", customer));
        await _db.SaveChangesAsync(cancellationToken);
        return ToResponse(customer, request.OpeningDebit);
    }

    public async Task DeactivateAsync(Guid id, CancellationToken cancellationToken)
    {
        var customer = await _db.Customers.SingleOrDefaultAsync(c => c.TenantId == _tenant.TenantId && c.Id == id && c.IsActive, cancellationToken)
            ?? throw new NotFoundException("Customer was not found.");
        if (customer.IsWalkIn) throw new ConflictException("The walk-in customer cannot be deleted.");
        customer.IsActive = false;
        _db.AuditLogs.Add(Audit("CustomerDeactivated", "Customer", id, customer));
        _db.OutboxEvents.Add(Outbox("CustomerDeactivated", customer));
        await _db.SaveChangesAsync(cancellationToken);
    }

    private static CustomerResponse ToResponse(Customer c, decimal openingDebit = 0) => new(c.Id, c.DisplayName, c.Phone, c.Email, c.Gstin, c.StateCode, c.CreditLimit, c.IsWalkIn, c.BusinessName, c.Address, openingDebit, c.IsActive);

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

    private static void ValidateUpdate(UpdateCustomerRequest request)
    {
        var errors = new Dictionary<string, string[]>();
        if (string.IsNullOrWhiteSpace(request.DisplayName)) errors["displayName"] = ["Display name is required."];
        if (request.OpeningDebit < 0 || request.OpeningDebit != decimal.Round(request.OpeningDebit, 2)) errors["openingDebit"] = ["Opening debit must be a non-negative amount with at most two decimal places."];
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
