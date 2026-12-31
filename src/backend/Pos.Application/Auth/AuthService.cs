using Microsoft.EntityFrameworkCore;
using System.Data;
using System.Net.Mail;
using Pos.Application.Common;
using Pos.Domain.Security;
using Pos.Infrastructure.Persistence;
using Permission = Pos.Domain.Identity.Permission;
using BusinessType = Pos.Domain.Tenancy.BusinessType;
using TenantStatus = Pos.Domain.Tenancy.TenantStatus;
using TerminalStatus = Pos.Domain.Tenancy.TerminalStatus;
using TaxBehavior = Pos.Domain.Catalog.TaxBehavior;

namespace Pos.Application.Auth;

public interface ITokenIssuer
{
    string Issue(CurrentUser user, bool billingOnly = false);
}

public sealed class AuthService
{
    private readonly CommerceDbContext _db;
    private readonly IPasswordHasher _passwordHasher;
    private readonly ITokenIssuer _tokenIssuer;
    private readonly Microsoft.Extensions.Configuration.IConfiguration _configuration;

    public AuthService(CommerceDbContext db, IPasswordHasher passwordHasher, ITokenIssuer tokenIssuer, Microsoft.Extensions.Configuration.IConfiguration configuration)
    {
        _db = db;
        _passwordHasher = passwordHasher;
        _tokenIssuer = tokenIssuer;
        _configuration = configuration;
    }

    public async Task<LoginResponse> LoginAsync(LoginRequest request, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Email) || string.IsNullOrWhiteSpace(request.Password))
        {
            throw new AppValidationException(new Dictionary<string, string[]> { ["credentials"] = ["Username or email and password are required."] });
        }

        var identifier = request.Email.Trim().ToLowerInvariant();
        var user = await _db.Users.SingleOrDefaultAsync(u => u.IsActive &&
            ((u.Email != null && u.Email.ToLower() == identifier) || (u.Username != null && u.Username.ToLower() == identifier)), cancellationToken)
            ?? throw new ForbiddenException("The username or password is incorrect.");

        if (!_passwordHasher.Verify(request.Password, user.PasswordHash))
            throw new ForbiddenException("The username or password is incorrect.");

        var tenant = await _db.Tenants.AsNoTracking().SingleOrDefaultAsync(t => t.Id == user.TenantId, cancellationToken);
        var subscription = await _db.PortalSubscriptions.AsNoTracking().SingleOrDefaultAsync(s => s.TenantId == user.TenantId, cancellationToken);
        if (!TenantSubscriptionAccess.CanAccessBilling(tenant?.Status, subscription))
            throw new ForbiddenException("Account is inactive.");

        var billingOnly = !TenantSubscriptionAccess.IsAllowed(tenant?.Status, subscription, TenantSubscriptionAccess.IndiaToday(), string.Equals(_configuration["PILOT_ENFORCE_TRIAL_EXPIRY"], "true", StringComparison.OrdinalIgnoreCase));

        var permissions = await IdentityPermissions.LoadAsync(_db, user.TenantId, user.Id, cancellationToken);

        var loginIdentity = user.Email ?? user.Username ?? "";
        var currentUser = new CurrentUser(user.Id, user.TenantId, loginIdentity, permissions.ToHashSet(), user.AuthVersion);
        return new LoginResponse(_tokenIssuer.Issue(currentUser, billingOnly), user.TenantId, user.Id, user.DisplayName, loginIdentity, permissions, billingOnly);
    }

    public async Task<LoginResponse> RegisterAsync(RegisterRequest request, CancellationToken ct)
    {
        var ownerName = Clean(request.OwnerName, 160, "ownerName");
        var shopName = Clean(request.ShopName, 160, "shopName");
        var email = request.Email?.Trim().ToLowerInvariant() ?? "";
        if (email.Length > 220 || !MailAddress.TryCreate(email, out var parsed) || parsed.Address != email)
            throw Invalid("email", "Enter a valid email address.");
        if (string.IsNullOrWhiteSpace(request.Password) || request.Password.Length is < 12 or > 128)
            throw Invalid("password", "Use a password of 12-128 characters.");
        var stateCode = request.StateCode?.Trim() ?? "";
        if (stateCode.Length != 2 || stateCode.Any(c => !char.IsAsciiDigit(c)))
            throw Invalid("stateCode", "Enter the two-digit GST state code for the shop.");

        await using var tx = await _db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
        await TransactionLocks.LockAsync(_db, $"registration:{email}", ct);
        if (await _db.Users.AnyAsync(u => u.Email != null && u.Email.ToLower() == email, ct))
            throw new ConflictException("An account with this email already exists. Sign in or use another email.");

        var tenantId = Guid.NewGuid();
        var organizationId = Guid.NewGuid();
        var businessId = Guid.NewGuid();
        var locationId = Guid.NewGuid();
        var terminalId = Guid.NewGuid();
        var warehouseId = Guid.NewGuid();
        var roleId = Guid.NewGuid();
        var cashierRoleId = Guid.NewGuid();
        var userId = Guid.NewGuid();
        var registrationDate = TenantSubscriptionAccess.IndiaToday();
        var planSettings = await _db.PortalPlanSettings.AsNoTracking().SingleOrDefaultAsync(x => x.Id == "global", ct);
        _db.Tenants.Add(new Tenant { Id = tenantId, Name = shopName, Status = TenantStatus.Active });
        _db.PortalSubscriptions.Add(new PortalSubscription
        {
            TenantId = tenantId,
            PlanName = planSettings?.PlanName ?? "Starter",
            Status = PortalSubscriptionStatus.Trial,
            Amount = planSettings?.Amount ?? 0,
            Currency = planSettings?.Currency ?? "INR",
            BillingIntervalMonths = planSettings?.BillingIntervalMonths ?? 1,
            StartedOn = registrationDate,
            RenewsOn = registrationDate.AddDays(14),
            GraceDays = planSettings?.GraceDays ?? 7,
            BillingEmail = email
        });
        _db.Organizations.Add(new Organization { Id = organizationId, TenantId = tenantId, Name = shopName, LegalName = shopName });
        _db.Businesses.Add(new Business { Id = businessId, TenantId = tenantId, OrganizationId = organizationId, Name = shopName, BusinessType = BusinessType.Retail });
        _db.Locations.Add(new Location { Id = locationId, TenantId = tenantId, OrganizationId = organizationId, BusinessId = businessId, Name = "Main Store", Code = "MAIN", StateCode = stateCode, DefaultSalesWarehouseId = warehouseId });
        _db.Warehouses.Add(new Warehouse { Id = warehouseId, TenantId = tenantId, LocationId = locationId, Name = "Main Warehouse", Code = "MAIN" });
        _db.Terminals.Add(new Terminal { Id = terminalId, TenantId = tenantId, LocationId = locationId, Name = "Front Counter", DeviceCode = "COUNTER-1", Status = TerminalStatus.Active });
        _db.Roles.Add(new Role { Id = roleId, TenantId = tenantId, Name = "Owner" });
        foreach (var permission in Enum.GetValues<Permission>())
            _db.RolePermissions.Add(new RolePermission { RoleId = roleId, Permission = permission });
        _db.Roles.Add(new Role { Id = cashierRoleId, TenantId = tenantId, Name = "Cashier" });
        _db.RolePermissions.Add(new RolePermission { RoleId = cashierRoleId, Permission = Permission.CompleteSale });
        var user = new User { Id = userId, TenantId = tenantId, DisplayName = ownerName, Email = email, PasswordHash = _passwordHasher.Hash(request.Password) };
        _db.Users.Add(user);
        _db.UserRoles.Add(new UserRole { UserId = userId, RoleId = roleId });
        _db.Categories.Add(new Category { Id = Guid.NewGuid(), TenantId = tenantId, Name = "General" });
        foreach (var rate in new[] { 0m, 0.05m, 0.12m, 0.18m, 0.28m })
            _db.TaxCategories.Add(new TaxCategory { Id = Guid.NewGuid(), TenantId = tenantId, Name = $"GST {rate * 100:0}% · Inclusive", CountryCode = "IN", Rate = rate, TaxBehavior = TaxBehavior.Inclusive });
        _db.AuditLogs.Add(new AuditLog { Id = Guid.NewGuid(), TenantId = tenantId, ActorUserId = userId, Action = "TenantRegistered", EntityName = "Tenant", EntityId = tenantId, OccurredAtUtc = DateTimeOffset.UtcNow,
            AfterJson = System.Text.Json.JsonSerializer.Serialize(new { ShopName = shopName, OwnerName = ownerName, Email = email }) });
        await _db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);

        var permissions = Enum.GetValues<Permission>().Order().ToArray();
        var currentUser = new CurrentUser(user.Id, tenantId, user.Email ?? "", permissions.ToHashSet(), user.AuthVersion);
        return new LoginResponse(_tokenIssuer.Issue(currentUser), tenantId, userId, ownerName, email, permissions);
    }

    private static string Clean(string? value, int maxLength, string field)
    {
        if (string.IsNullOrWhiteSpace(value) || value.Trim().Length > maxLength)
            throw Invalid(field, $"Enter a value of at most {maxLength} characters.");
        return value.Trim();
    }

    private static AppValidationException Invalid(string field, string message) =>
        new(new Dictionary<string, string[]> { [field] = [message] });
}
