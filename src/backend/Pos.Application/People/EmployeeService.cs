using Microsoft.EntityFrameworkCore;
using Pos.Application.Common;
using Pos.Application.Retail;
using Pos.Infrastructure.Persistence;

namespace Pos.Application.People;

public sealed record EmployeeFields(string Code, string DisplayName, Guid LocationId, string JobTitle, DateOnly JoinedOn, bool IsActive);
public sealed record CreateEmployeeRequest(Guid ClientGeneratedId, EmployeeFields Fields);
public sealed record UpdateEmployeeRequest(long Version, EmployeeFields Fields);
public sealed record EmployeeResponse(Guid Id, string Code, string DisplayName, Guid LocationId, string LocationName, string JobTitle, DateOnly JoinedOn, bool IsActive, long Version);
public sealed record WorkLocationResponse(Guid Id, string Name);

public sealed class EmployeeService(CommerceDbContext db, ITenantContext tenant)
{
    public Task<WorkLocationResponse[]> LocationsAsync(CancellationToken ct) => db.Locations.AsNoTracking().Where(l => l.TenantId == tenant.TenantId)
        .OrderBy(l => l.Name).ThenBy(l => l.Id).Select(l => new WorkLocationResponse(l.Id, l.Name)).ToArrayAsync(ct);

    public async Task<PagedResponse<EmployeeResponse>> ListAsync(string? q, bool? isActive, int page, CancellationToken ct)
    {
        if (page < 1 || page > 100000 || q?.Length > 160) throw RetailTransactions.Invalid("query", "Use a valid page and search of at most 160 characters.");
        var query = db.Employees.AsNoTracking().Where(e => e.TenantId == tenant.TenantId);
        if (isActive is { } active) query = query.Where(e => e.IsActive == active);
        if (!string.IsNullOrWhiteSpace(q))
        {
            var term = q.Trim().ToLowerInvariant();
            query = query.Where(e => e.Code.ToLower().Contains(term) || e.DisplayName.ToLower().Contains(term) || e.JobTitle.ToLower().Contains(term));
        }
        var count = await query.CountAsync(ct);
        var rows = await Project(query.OrderBy(e => e.DisplayName).ThenBy(e => e.Id).Skip((page - 1) * 20).Take(20)).ToArrayAsync(ct);
        return new(rows, page, 20, count);
    }

    public async Task<EmployeeResponse> CreateAsync(CreateEmployeeRequest request, CancellationToken ct)
    {
        if (request.ClientGeneratedId == Guid.Empty) throw RetailTransactions.Invalid("clientGeneratedId", "A permanent command UUID is required.");
        var fields = Validate(request.Fields); var hash = RetailTransactions.Hash(fields);
        var id = await RetailTransactions.RunAsync(db, async token =>
        {
            await LockAsync(token);
            var replay = await db.Employees.SingleOrDefaultAsync(e => e.TenantId == tenant.TenantId && e.ClientGeneratedId == request.ClientGeneratedId, token);
            if (replay is not null)
            {
                if (replay.RequestHash != hash) throw new ConflictException("Command UUID was used with another employee payload.");
                return replay.Id;
            }
            await CheckReferencesAsync(fields, null, token);
            var employee = new Employee { Id = Guid.NewGuid(), TenantId = tenant.TenantId, ClientGeneratedId = request.ClientGeneratedId, RequestHash = hash };
            Assign(employee, fields); db.Employees.Add(employee); Audit("EmployeeCreated", employee, fields); return employee.Id;
        }, ct);
        return await Project(db.Employees.AsNoTracking().Where(e => e.TenantId == tenant.TenantId && e.Id == id)).SingleAsync(ct);
    }

    public async Task<EmployeeResponse> UpdateAsync(Guid id, UpdateEmployeeRequest request, CancellationToken ct)
    {
        var fields = Validate(request.Fields);
        await RetailTransactions.RunAsync(db, async token =>
        {
            await LockAsync(token);
            var employee = await db.Employees.SingleOrDefaultAsync(e => e.TenantId == tenant.TenantId && e.Id == id, token) ?? throw new NotFoundException("Employee not found.");
            if (employee.Version != request.Version) throw new ConflictException("Employee changed. Refresh before editing.");
            await CheckReferencesAsync(fields, id, token);
            Assign(employee, fields);
            db.Entry(employee).Property(e => e.DisplayName).IsModified = true;
            Audit("EmployeeUpdated", employee, fields); return id;
        }, ct);
        return await Project(db.Employees.AsNoTracking().Where(e => e.TenantId == tenant.TenantId && e.Id == id)).SingleAsync(ct);
    }

    private IQueryable<EmployeeResponse> Project(IQueryable<Employee> employees) => employees.Join(db.Locations.Where(l => l.TenantId == tenant.TenantId), e => e.LocationId, l => l.Id,
        (e, l) => new EmployeeResponse(e.Id, e.Code, e.DisplayName, l.Id, l.Name, e.JobTitle, e.JoinedOn, e.IsActive, e.Version));

    private Task LockAsync(CancellationToken ct) => TransactionLocks.LockAsync(db, $"employees:{tenant.TenantId}", ct);
    private async Task CheckReferencesAsync(EmployeeFields f, Guid? id, CancellationToken ct)
    {
        if (!await db.Locations.AnyAsync(l => l.TenantId == tenant.TenantId && l.Id == f.LocationId, ct)) throw new NotFoundException("Work location not found.");
        if (await db.Employees.AnyAsync(e => e.TenantId == tenant.TenantId && e.Code == f.Code && e.Id != id, ct)) throw new ConflictException("Employee code already exists.");
    }
    private void Audit(string action, Employee e, EmployeeFields fields) => RetailTransactions.Audit(db, tenant, action, "Employee", e.Id, Guid.Empty,
        new { e.Id, fields.Code, fields.LocationId, fields.IsActive });
    private static void Assign(Employee e, EmployeeFields f)
    { e.Code = f.Code; e.DisplayName = f.DisplayName; e.LocationId = f.LocationId; e.JobTitle = f.JobTitle; e.JoinedOn = f.JoinedOn; e.IsActive = f.IsActive; }
    private static EmployeeFields Validate(EmployeeFields? f)
    {
        if (f is null || string.IsNullOrWhiteSpace(f.Code) || f.Code.Trim().Length > 32 || f.Code.Trim().Any(c => !char.IsAsciiLetterOrDigit(c) && c is not ('-' or '_')) ||
            string.IsNullOrWhiteSpace(f.DisplayName) || f.DisplayName.Trim().Length > 160 || f.JobTitle is null || f.JobTitle.Trim().Length > 100 || f.JoinedOn.Year < 1900 || f.JoinedOn.Year > 9998)
            throw RetailTransactions.Invalid("employee", "Use a code (letters, numbers, hyphen or underscore; max 32), a name (max 160), job title (max 100) and a joining date from 1900 onward.");
        return f with { Code = f.Code.Trim().ToUpperInvariant(), DisplayName = f.DisplayName.Trim(), JobTitle = f.JobTitle.Trim() };
    }
}
