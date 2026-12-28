using Microsoft.EntityFrameworkCore;
using Pos.Application.Common;
using Pos.Infrastructure.Persistence;

namespace Pos.Application.Tenancy;

public sealed class TenancyService
{
    private readonly CommerceDbContext _db;
    private readonly ITenantContext _tenant;

    public TenancyService(CommerceDbContext db, ITenantContext tenant)
    {
        _db = db;
        _tenant = tenant;
    }

    public async Task<BootstrapResponse> BootstrapAsync(CancellationToken cancellationToken)
    {
        var tenant = await _db.Tenants.AsNoTracking().SingleAsync(t => t.Id == _tenant.TenantId, cancellationToken);
        var organization = await _db.Organizations.AsNoTracking().FirstAsync(o => o.TenantId == _tenant.TenantId, cancellationToken);
        var business = await _db.Businesses.AsNoTracking().FirstAsync(b => b.TenantId == _tenant.TenantId && b.OrganizationId == organization.Id, cancellationToken);
        var location = await _db.Locations.AsNoTracking().FirstAsync(l => l.TenantId == _tenant.TenantId && l.BusinessId == business.Id, cancellationToken);
        var terminal = await _db.Terminals.AsNoTracking().FirstAsync(t => t.TenantId == _tenant.TenantId && t.LocationId == location.Id, cancellationToken);
        return new BootstrapResponse(tenant.Id, tenant.Name, organization.Id, business.Id, location.Id, terminal.Id, location.DefaultSalesWarehouseId, business.BusinessType);
    }

    public async Task<IReadOnlyList<TerminalContextResponse>> TerminalsAsync(CancellationToken cancellationToken)
    {
        return await _db.Terminals.AsNoTracking()
            .Where(t => t.TenantId == _tenant.TenantId && t.Status == Pos.Domain.Tenancy.TerminalStatus.Active)
            .Join(_db.Locations.Where(l => l.TenantId == _tenant.TenantId), t => t.LocationId, l => l.Id, (t, l) => new { Terminal = t, Location = l })
            .OrderBy(x => x.Location.Name).ThenBy(x => x.Terminal.Name)
            .Select(x => new TerminalContextResponse(_tenant.TenantId, x.Location.OrganizationId, x.Location.BusinessId, x.Location.Id, x.Location.Name, x.Terminal.Id, x.Terminal.Name, x.Location.DefaultSalesWarehouseId))
            .ToArrayAsync(cancellationToken);
    }

    public async Task<BusinessProfileResponse> BusinessProfileAsync(CancellationToken cancellationToken)
    {
        var organization = await _db.Organizations.AsNoTracking().Where(o => o.TenantId == _tenant.TenantId)
            .OrderBy(o => o.CreatedAtUtc).FirstOrDefaultAsync(cancellationToken)
            ?? throw new NotFoundException("Business profile not found.");
        var business = await _db.Businesses.AsNoTracking().Where(b => b.TenantId == _tenant.TenantId && b.OrganizationId == organization.Id)
            .OrderBy(b => b.CreatedAtUtc).FirstOrDefaultAsync(cancellationToken)
            ?? throw new NotFoundException("Business profile not found.");
        return new(organization.Id, business.Id, business.Name, organization.LegalName, organization.Gstin, business.BusinessType, organization.Version, business.Version);
    }

    public async Task<BusinessProfileResponse> UpdateBusinessProfileAsync(UpdateBusinessProfileRequest request, CancellationToken cancellationToken)
    {
        var businessName = CleanProfileValue(request.BusinessName, 160, "businessName");
        var legalName = CleanProfileValue(request.LegalName, 160, "legalName");
        var gstin = string.IsNullOrWhiteSpace(request.Gstin) ? null : request.Gstin.Trim().ToUpperInvariant();
        if (gstin is not null && !System.Text.RegularExpressions.Regex.IsMatch(gstin, @"^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$", System.Text.RegularExpressions.RegexOptions.CultureInvariant))
            throw new AppValidationException(new Dictionary<string, string[]> { ["gstin"] = ["Enter a valid 15-character GSTIN, or leave this field blank if the business is not GST registered."] });

        var organization = await _db.Organizations.Where(o => o.TenantId == _tenant.TenantId).OrderBy(o => o.CreatedAtUtc).FirstOrDefaultAsync(cancellationToken)
            ?? throw new NotFoundException("Business profile not found.");
        var business = await _db.Businesses.Where(b => b.TenantId == _tenant.TenantId && b.OrganizationId == organization.Id).OrderBy(b => b.CreatedAtUtc).FirstOrDefaultAsync(cancellationToken)
            ?? throw new NotFoundException("Business profile not found.");
        organization.Name = businessName;
        organization.LegalName = legalName;
        organization.Gstin = gstin;
        business.Name = businessName;
        await _db.SaveChangesAsync(cancellationToken);
        return new(organization.Id, business.Id, business.Name, organization.LegalName, organization.Gstin, business.BusinessType, organization.Version, business.Version);
    }

    private static string CleanProfileValue(string? value, int maxLength, string field)
    {
        var trimmed = value?.Trim();
        if (string.IsNullOrWhiteSpace(trimmed) || trimmed.Length > maxLength)
            throw new AppValidationException(new Dictionary<string, string[]> { [field] = [$"Enter a value of at most {maxLength} characters."] });
        return trimmed;
    }
}
