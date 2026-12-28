namespace Pos.Application.Tenancy;

public sealed record BootstrapResponse(Guid TenantId, string TenantName, Guid OrganizationId, Guid BusinessId, Guid LocationId, Guid TerminalId, Guid WarehouseId, Pos.Domain.Tenancy.BusinessType BusinessType);
public sealed record TerminalContextResponse(Guid TenantId, Guid OrganizationId, Guid BusinessId, Guid LocationId, string LocationName, Guid TerminalId, string TerminalName, Guid WarehouseId);
public sealed record BusinessProfileResponse(Guid OrganizationId, Guid BusinessId, string BusinessName, string LegalName, string? Gstin,
    Pos.Domain.Tenancy.BusinessType BusinessType, long OrganizationVersion, long BusinessVersion);
public sealed record UpdateBusinessProfileRequest(string BusinessName, string LegalName, string? Gstin);
