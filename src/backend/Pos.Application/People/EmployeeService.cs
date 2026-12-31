using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Pos.Application.Auth;
using Pos.Application.Common;
using Pos.Application.Retail;
using Pos.Domain.Identity;
using Pos.Domain.Security;
using Pos.Infrastructure.Persistence;
using User = Pos.Infrastructure.Persistence.User;

namespace Pos.Application.People;

public sealed record EmployeeFields(string Code, string DisplayName, Guid LocationId, string JobTitle, string Address, decimal MonthlySalary, DateOnly JoinedOn, bool IsActive);
public sealed record CreateEmployeeRequest(Guid ClientGeneratedId, EmployeeFields Fields, string? Username, string? Password, Guid[]? RoleIds);
public sealed record UpdateEmployeeRequest(long Version, EmployeeFields Fields, string? Username, string? Password, Guid[]? RoleIds);
public sealed record EmployeeResponse(Guid Id, string Code, string DisplayName, Guid LocationId, string LocationName, string JobTitle,
    string Address, decimal MonthlySalary, DateOnly JoinedOn, bool IsActive, string? Username, IReadOnlyList<Guid> RoleIds, long Version);
public sealed record WorkLocationResponse(Guid Id, string Name);

public sealed class EmployeeService(CommerceDbContext db, ITenantContext tenant, IPasswordHasher hasher)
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
        return new(await WithRolesAsync(rows, ct), page, 20, count);
    }

    public async Task<EmployeeResponse> CreateAsync(CreateEmployeeRequest request, CancellationToken ct)
    {
        if (request.ClientGeneratedId == Guid.Empty) throw RetailTransactions.Invalid("clientGeneratedId", "A permanent command UUID is required.");
        var fields = Validate(request.Fields);
        var username = Username(request.Username, required: false);
        var password = request.Password ?? "";
        var roleIds = request.RoleIds?.Distinct().Order().ToArray() ?? [];
        if (username is null && (password.Length > 0 || roleIds.Length > 0)) throw RetailTransactions.Invalid("username", "Enter a username before adding sign-in access.");
        if (username is not null) ValidatePassword(password);
        var requestHash = RetailTransactions.Hash(new { fields, username, Roles = roleIds, Password = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(password))) });
        var id = await RetailTransactions.RunAsync(db, async token =>
        {
            await TransactionLocks.LockAsync(db, $"employees:{tenant.TenantId}", token);
            var replay = await db.Employees.SingleOrDefaultAsync(e => e.TenantId == tenant.TenantId && e.ClientGeneratedId == request.ClientGeneratedId, token);
            if (replay is not null)
            {
                if (replay.RequestHash != requestHash) throw new ConflictException("Command UUID was used with another employee payload.");
                return replay.Id;
            }
            await CheckReferencesAsync(fields, null, token);
            var employee = new Employee { Id = Guid.NewGuid(), TenantId = tenant.TenantId, ClientGeneratedId = request.ClientGeneratedId, RequestHash = requestHash };
            Assign(employee, fields);
            if (username is not null) employee.UserId = await CreateLoginAsync(employee, username, password, roleIds, token);
            db.Employees.Add(employee);
            Audit("EmployeeCreated", employee, new { fields.LocationId, fields.IsActive, LoginCreated = username is not null, RoleIds = roleIds });
            return employee.Id;
        }, ct);
        return (await WithRolesAsync([await Project(db.Employees.AsNoTracking().Where(e => e.TenantId == tenant.TenantId && e.Id == id)).SingleAsync(ct)], ct))[0];
    }

    public async Task<EmployeeResponse> UpdateAsync(Guid id, UpdateEmployeeRequest request, CancellationToken ct)
    {
        var fields = Validate(request.Fields);
        var username = Username(request.Username, required: false);
        var password = request.Password ?? "";
        await RetailTransactions.RunAsync(db, async token =>
        {
            await TransactionLocks.LockAsync(db, $"employees:{tenant.TenantId}", token);
            var employee = await db.Employees.SingleOrDefaultAsync(e => e.TenantId == tenant.TenantId && e.Id == id, token) ?? throw new NotFoundException("Employee not found.");
            if (employee.Version != request.Version) throw new ConflictException("Employee changed. Refresh before editing.");
            await CheckReferencesAsync(fields, id, token);
            var canManageUsers = tenant.HasPermission(Permission.ManageUsers);
            if (!canManageUsers && request.Username is not null)
                throw new ForbiddenException("Worker sign-in accounts and role assignments can only be changed by someone with Worker settings access.");
            if (employee.UserId is { } loginId)
                await TransactionLocks.LockAsync(db, $"password-recovery:{tenant.TenantId}:{loginId}", token);
            var user = employee.UserId is { } userId
                ? await db.Users.SingleOrDefaultAsync(u => u.TenantId == tenant.TenantId && u.Id == userId, token) ?? throw new ConflictException("Worker login account is unavailable.")
                : null;
            if (username is not null && user is null && string.IsNullOrWhiteSpace(password))
                throw RetailTransactions.Invalid("password", "Set an initial password when creating worker sign-in access.");
            if (password.Length > 0) ValidatePassword(password);
            var roleIds = request.RoleIds?.Distinct().Order().ToArray();
            var nextUsername = username ?? user?.Username;
            if (user is null && username is not null)
            {
                RequireUserAdministration();
                await CheckUsernameAsync(nextUsername!, null, token);
                var newUserId = await CreateLoginAsync(employee, nextUsername!, password, roleIds ?? [], token, fields.DisplayName, fields.IsActive);
                employee.UserId = newUserId;
            }
            else if (user is not null)
            {
                if (user.IsActive != fields.IsActive || password.Length > 0)
                    db.PasswordResetTokens.RemoveRange(await db.PasswordResetTokens.Where(x => x.TenantId == tenant.TenantId && x.UserId == user.Id).ToArrayAsync(token));
                user.DisplayName = fields.DisplayName;
                db.Entry(user).Property(u => u.DisplayName).IsModified = true;
                var accountSettingsChanged = username is not null || password.Length > 0 || roleIds is not null;
                if (accountSettingsChanged)
                {
                    await CheckUsernameAsync(nextUsername!, user.Id, token);
                    var oldRoleIds = await db.UserRoles.Where(r => r.UserId == user.Id).Select(r => r.RoleId).Order().ToArrayAsync(token);
                    var wantedRoles = roleIds ?? oldRoleIds;
                    await ValidateRolesAsync(wantedRoles, token);
                    var rolesChanged = !oldRoleIds.SequenceEqual(wantedRoles.Order());
                    var passwordChanged = password.Length > 0;
                    user.Username = nextUsername;
                    if (user.IsActive != fields.IsActive) { user.IsActive = fields.IsActive; user.AuthVersion++; }
                    if (rolesChanged || passwordChanged) user.AuthVersion++;
                    if (passwordChanged) user.PasswordHash = hasher.Hash(password);
                    if (rolesChanged)
                    {
                        var old = await db.UserRoles.Where(r => r.UserId == user.Id).ToArrayAsync(token);
                        db.UserRoles.RemoveRange(old);
                        foreach (var roleId in wantedRoles) db.UserRoles.Add(new UserRole { UserId = user.Id, RoleId = roleId });
                    }
                    db.Entry(user).Property(u => u.Username).IsModified = true;
                    db.Entry(user).Property(u => u.IsActive).IsModified = true;
                    db.Entry(user).Property(u => u.AuthVersion).IsModified = true;
                    if (passwordChanged) db.Entry(user).Property(u => u.PasswordHash).IsModified = true;
                }
                else
                {
                    if (user.IsActive != fields.IsActive) { user.IsActive = fields.IsActive; user.AuthVersion++; }
                }
            }
            Assign(employee, fields);
            db.Entry(employee).Property(e => e.DisplayName).IsModified = true;
            Audit("EmployeeUpdated", employee, new { fields.LocationId, fields.IsActive, HasLogin = employee.UserId is not null, RoleIds = roleIds });
            return id;
        }, ct);
        return (await WithRolesAsync([await Project(db.Employees.AsNoTracking().Where(e => e.TenantId == tenant.TenantId && e.Id == id)).SingleAsync(ct)], ct))[0];
    }

    private async Task<Guid> CreateLoginAsync(Employee employee, string username, string password, Guid[] roleIds,
        CancellationToken ct, string? displayName = null, bool isActive = true)
    {
        RequireUserAdministration();
        ValidatePassword(password);
        await CheckUsernameAsync(username, null, ct);
        await ValidateRolesAsync(roleIds, ct);
        var user = new User { Id = Guid.NewGuid(), TenantId = tenant.TenantId, DisplayName = displayName ?? employee.DisplayName,
            Email = null, Username = username, PasswordHash = hasher.Hash(password), IsActive = isActive };
        db.Users.Add(user);
        foreach (var roleId in roleIds) db.UserRoles.Add(new UserRole { UserId = user.Id, RoleId = roleId });
        db.AuditLogs.Add(new AuditLog { Id = Guid.NewGuid(), TenantId = tenant.TenantId, ActorUserId = tenant.UserId,
            Action = "WorkerLoginCreated", EntityName = "User", EntityId = user.Id, OccurredAtUtc = DateTimeOffset.UtcNow,
            AfterJson = System.Text.Json.JsonSerializer.Serialize(new { employee.Id, user.Username, RoleIds = roleIds }) });
        return user.Id;
    }

    private async Task CheckUsernameAsync(string username, Guid? userId, CancellationToken ct)
    {
        if (await db.Users.AnyAsync(u => u.Username != null && u.Username.ToLower() == username && u.Id != userId, ct))
            throw new ConflictException("That username is already in use. Choose another one.");
    }
    private async Task ValidateRolesAsync(Guid[] roleIds, CancellationToken ct)
    {
        if (roleIds.Length > 50) throw RetailTransactions.Invalid("roleIds", "Select at most 50 roles.");
        if (await db.Roles.CountAsync(r => r.TenantId == tenant.TenantId && roleIds.Contains(r.Id), ct) != roleIds.Length)
            throw RetailTransactions.Invalid("roleIds", "A selected role is unavailable.");
    }
    private void RequireUserAdministration()
    {
        if (!tenant.HasPermission(Permission.ManageUsers)) throw new ForbiddenException("User administration permission is required to configure worker logins.");
    }

    private IQueryable<EmployeeResponse> Project(IQueryable<Employee> employees) =>
        from employee in employees
        join location in db.Locations.Where(l => l.TenantId == tenant.TenantId) on employee.LocationId equals location.Id
        join matchedUser in db.Users.Where(u => u.TenantId == tenant.TenantId) on employee.UserId equals (Guid?)matchedUser.Id into userRows
        from user in userRows.DefaultIfEmpty()
        select new EmployeeResponse(employee.Id, employee.Code, employee.DisplayName, location.Id, location.Name, employee.JobTitle,
            employee.Address, employee.MonthlySalary, employee.JoinedOn, employee.IsActive, user == null ? null : user.Username, Array.Empty<Guid>(), employee.Version);

    private async Task<EmployeeResponse[]> WithRolesAsync(EmployeeResponse[] rows, CancellationToken ct)
    {
        var employeeIds = rows.Select(x => x.Id).ToArray();
        var roleRows = await (from employee in db.Employees.AsNoTracking()
                              join assignment in db.UserRoles.AsNoTracking() on employee.UserId equals (Guid?)assignment.UserId
                              where employee.TenantId == tenant.TenantId && employeeIds.Contains(employee.Id)
                              select new { employee.Id, assignment.RoleId }).ToArrayAsync(ct);
        return rows.Select(row => row with { RoleIds = roleRows.Where(item => item.Id == row.Id).Select(item => item.RoleId).Order().ToArray() }).ToArray();
    }

    private async Task CheckReferencesAsync(EmployeeFields fields, Guid? id, CancellationToken ct)
    {
        if (!await db.Locations.AnyAsync(l => l.TenantId == tenant.TenantId && l.Id == fields.LocationId, ct)) throw new NotFoundException("Work location not found.");
        if (await db.Employees.AnyAsync(e => e.TenantId == tenant.TenantId && e.Code == fields.Code && e.Id != id, ct)) throw new ConflictException("Employee code already exists.");
    }
    private void Audit(string action, Employee employee, object value) => RetailTransactions.Audit(db, tenant, action, "Employee", employee.Id, Guid.Empty, value);
    private static void Assign(Employee employee, EmployeeFields fields)
    {
        employee.Code = fields.Code; employee.DisplayName = fields.DisplayName; employee.LocationId = fields.LocationId;
        employee.JobTitle = fields.JobTitle; employee.Address = fields.Address; employee.MonthlySalary = fields.MonthlySalary;
        employee.JoinedOn = fields.JoinedOn; employee.IsActive = fields.IsActive;
    }
    private static EmployeeFields Validate(EmployeeFields? fields)
    {
        if (fields is null || string.IsNullOrWhiteSpace(fields.Code) || fields.Code.Trim().Length > 32 ||
            fields.Code.Trim().Any(c => !char.IsAsciiLetterOrDigit(c) && c is not ('-' or '_')) ||
            string.IsNullOrWhiteSpace(fields.DisplayName) || fields.DisplayName.Trim().Length > 160 ||
            fields.JobTitle is null || fields.JobTitle.Trim().Length > 100 || fields.Address is null || fields.Address.Trim().Length > 320 ||
            fields.MonthlySalary < 0 || fields.MonthlySalary > 9_999_999_999_999_999.99m || fields.MonthlySalary != decimal.Round(fields.MonthlySalary, 2) ||
            fields.JoinedOn.Year < 1900 || fields.JoinedOn.Year > 9998)
            throw RetailTransactions.Invalid("employee", "Enter a valid code, name, job title, address, monthly salary and joining date.");
        return fields with { Code = fields.Code.Trim().ToUpperInvariant(), DisplayName = fields.DisplayName.Trim(),
            JobTitle = fields.JobTitle.Trim(), Address = fields.Address.Trim() };
    }
    private static string? Username(string? value, bool required)
    {
        var username = value?.Trim().ToLowerInvariant();
        if (string.IsNullOrEmpty(username)) return required ? throw RetailTransactions.Invalid("username", "Enter a username.") : null;
        if (username.Length is < 3 or > 32 || username.Any(c => !char.IsAsciiLetterOrDigit(c) && c is not ('.' or '_' or '-')))
            throw RetailTransactions.Invalid("username", "Use 3–32 letters, numbers, dots, underscores or hyphens.");
        return username;
    }
    private static void ValidatePassword(string? password)
    {
        if (string.IsNullOrWhiteSpace(password) || password.Length is < 12 or > 128)
            throw RetailTransactions.Invalid("password", "Use a password of 12–128 characters.");
    }
}
