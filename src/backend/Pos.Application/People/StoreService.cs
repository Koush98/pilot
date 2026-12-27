using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Pos.Application.Common;
using Pos.Application.Retail;
using Pos.Domain.Identity;
using Pos.Infrastructure.Persistence;
using TerminalStatus = Pos.Domain.Tenancy.TerminalStatus;

namespace Pos.Application.People;

public sealed record StoreWorker(Guid Id, string Name, Guid LocationId, string LocationName);
public sealed record StoreResponse(Guid Id, string Name, string? Address, string? Contact, long Version, int WorkerCount);
public sealed record StoreCreateRequest(Guid ClientGeneratedId, string Name, string? Address, string? Contact, Guid[]? WorkerIds);
public sealed record StoreUpdateRequest(long Version, string Name, string? Address, string? Contact, Guid[]? WorkerIds);

public sealed class StoreService(CommerceDbContext db, ITenantContext tenant)
{
    public Task<StoreResponse[]> ListAsync(CancellationToken ct) => db.Locations.AsNoTracking()
        .Where(location => location.TenantId == tenant.TenantId)
        .OrderBy(location => location.Name).ThenBy(location => location.Id)
        .Select(location => new StoreResponse(location.Id, location.Name, location.Address, location.Contact, location.Version,
            db.Employees.Count(worker => worker.TenantId == tenant.TenantId && worker.LocationId == location.Id && worker.IsActive)))
        .ToArrayAsync(ct);

    public Task<StoreWorker[]> WorkersAsync(CancellationToken ct) =>
        (from worker in db.Employees.AsNoTracking()
         join location in db.Locations.AsNoTracking() on new { worker.TenantId, Id = worker.LocationId } equals new { location.TenantId, location.Id }
         where worker.TenantId == tenant.TenantId && worker.IsActive
         orderby worker.DisplayName, worker.Id
         select new StoreWorker(worker.Id, worker.DisplayName, location.Id, location.Name)).ToArrayAsync(ct);

    public async Task<StoreResponse> CreateAsync(StoreCreateRequest request, CancellationToken ct)
    {
        var (name, address, contact) = Validate(request.Name, request.Address, request.Contact);
        if (request.ClientGeneratedId == Guid.Empty) throw RetailTransactions.Invalid("clientGeneratedId", "A store identifier is required.");
        var workers = NormalizeWorkers(request.WorkerIds);
        var id = await RetailTransactions.RunAsync(db, async token =>
        {
            await TransactionLocks.LockAsync(db, $"stores:{tenant.TenantId}", token);
            var existing = await db.Locations.SingleOrDefaultAsync(x => x.TenantId == tenant.TenantId && x.Id == request.ClientGeneratedId, token);
            if (existing is not null)
            {
                if (existing.Name != name || existing.Address != address || existing.Contact != contact) throw new ConflictException("This store identifier was already used with different details.");
                return existing.Id;
            }
            var reference = await db.Locations.AsNoTracking().Where(x => x.TenantId == tenant.TenantId).OrderBy(x => x.CreatedAtUtc).FirstOrDefaultAsync(token)
                ?? throw new NotFoundException("A business location is required before adding a store.");
            var suffix = request.ClientGeneratedId.ToString("N");
            var warehouseId = Guid.NewGuid();
            var location = new Location { Id = request.ClientGeneratedId, TenantId = tenant.TenantId, OrganizationId = reference.OrganizationId,
                BusinessId = reference.BusinessId, Name = name, Code = $"S-{suffix}", StateCode = reference.StateCode, Address = address,
                Contact = contact, DefaultSalesWarehouseId = warehouseId };
            db.Locations.Add(location);
            db.Warehouses.Add(new Warehouse { Id = warehouseId, TenantId = tenant.TenantId, LocationId = location.Id, Name = "Main store", Code = $"W-{suffix}" });
            db.Terminals.Add(new Terminal { Id = Guid.NewGuid(), TenantId = tenant.TenantId, LocationId = location.Id, Name = "Front counter", DeviceCode = $"T-{suffix}", Status = TerminalStatus.Active });
            await AssignWorkersAsync(location.Id, workers, token);
            Audit("StoreCreated", location, workers);
            return location.Id;
        }, ct);
        return (await ListAsync(ct)).Single(x => x.Id == id);
    }

    public async Task<StoreResponse> UpdateAsync(Guid id, StoreUpdateRequest request, CancellationToken ct)
    {
        var (name, address, contact) = Validate(request.Name, request.Address, request.Contact);
        var workers = NormalizeWorkers(request.WorkerIds);
        await RetailTransactions.RunAsync(db, async token =>
        {
            await TransactionLocks.LockAsync(db, $"stores:{tenant.TenantId}", token);
            var location = await db.Locations.SingleOrDefaultAsync(x => x.TenantId == tenant.TenantId && x.Id == id, token)
                ?? throw new NotFoundException("Store not found.");
            if (location.Version != request.Version) throw new ConflictException("Store changed. Refresh before editing.");
            location.Name = name; location.Address = address; location.Contact = contact;
            await AssignWorkersAsync(id, workers, token);
            Audit("StoreUpdated", location, workers);
            return id;
        }, ct);
        return (await ListAsync(ct)).Single(x => x.Id == id);
    }

    private async Task AssignWorkersAsync(Guid locationId, Guid[] ids, CancellationToken ct)
    {
        if (ids.Length == 0) return;
        if (!tenant.HasPermission(Permission.ManageEmployees)) throw new ForbiddenException("Worker management permission is required to assign workers.");
        await TransactionLocks.LockAsync(db, $"employees:{tenant.TenantId}", ct);
        var workers = await db.Employees.Where(x => x.TenantId == tenant.TenantId && x.IsActive && ids.Contains(x.Id)).ToArrayAsync(ct);
        if (workers.Length != ids.Length) throw RetailTransactions.Invalid("workerIds", "A selected worker is unavailable.");
        foreach (var worker in workers)
        {
            if (worker.LocationId == locationId) continue;
            var previous = worker.LocationId;
            worker.LocationId = locationId;
            db.AuditLogs.Add(new AuditLog { Id = Guid.NewGuid(), TenantId = tenant.TenantId, ActorUserId = tenant.UserId, Action = "WorkerStoreChanged", EntityName = "Employee", EntityId = worker.Id, OccurredAtUtc = DateTimeOffset.UtcNow, AfterJson = JsonSerializer.Serialize(new { PreviousLocationId = previous, LocationId = locationId }) });
        }
    }

    private void Audit(string action, Location location, Guid[] workerIds) => db.AuditLogs.Add(new AuditLog {
        Id = Guid.NewGuid(), TenantId = tenant.TenantId, ActorUserId = tenant.UserId, Action = action, EntityName = "Location",
        EntityId = location.Id, OccurredAtUtc = DateTimeOffset.UtcNow,
        AfterJson = JsonSerializer.Serialize(new { location.Name, location.Address, location.Contact, WorkerIds = workerIds }) });

    private static Guid[] NormalizeWorkers(Guid[]? ids)
    {
        var unique = ids?.Distinct().ToArray() ?? [];
        if (unique.Length > 500 || unique.Any(x => x == Guid.Empty)) throw RetailTransactions.Invalid("workerIds", "Choose up to 500 valid workers.");
        return unique;
    }
    private static (string Name, string? Address, string? Contact) Validate(string? name, string? address, string? contact)
    {
        name = name?.Trim(); address = address?.Trim(); contact = contact?.Trim();
        if (string.IsNullOrEmpty(name) || name.Length > 160 || address?.Length > 500 || contact?.Length > 160)
            throw RetailTransactions.Invalid("store", "Enter a name of up to 160 characters, address up to 500, and contact up to 160.");
        return (name, string.IsNullOrEmpty(address) ? null : address, string.IsNullOrEmpty(contact) ? null : contact);
    }
}
