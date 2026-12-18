using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Pos.Application.Common;
using Pos.Infrastructure.Persistence;

namespace Pos.Application.Catalog;

public sealed class CategoryService
{
    private readonly CommerceDbContext _db;
    private readonly ITenantContext _tenant;

    public CategoryService(CommerceDbContext db, ITenantContext tenant)
    {
        _db = db;
        _tenant = tenant;
    }

    public async Task<CategoryResponse> CreateAsync(CreateCategoryRequest request, CancellationToken cancellationToken)
    {
        var name = request.Name?.Trim() ?? string.Empty;
        if (name.Length is < 1 or > 160)
            throw new AppValidationException(new Dictionary<string, string[]> { ["name"] = ["Enter a category name up to 160 characters."] });

        if (request.ParentCategoryId is Guid parentId && !await _db.Categories.AnyAsync(c => c.TenantId == _tenant.TenantId && c.Id == parentId, cancellationToken))
            throw new NotFoundException("Parent category was not found for this shop.");

        var normalized = name.ToLowerInvariant();
        if (await _db.Categories.AnyAsync(c => c.TenantId == _tenant.TenantId && c.ParentCategoryId == request.ParentCategoryId && c.Name.ToLower() == normalized, cancellationToken))
            throw new ConflictException("A category with this name already exists here.");

        var category = new Category { Id = Guid.NewGuid(), TenantId = _tenant.TenantId, Name = name, ParentCategoryId = request.ParentCategoryId };
        _db.Categories.Add(category);
        _db.AuditLogs.Add(new AuditLog
        {
            Id = Guid.NewGuid(), TenantId = _tenant.TenantId, ActorUserId = _tenant.UserId,
            Action = "CategoryCreated", EntityName = "Category", EntityId = category.Id,
            OccurredAtUtc = DateTimeOffset.UtcNow,
            AfterJson = JsonSerializer.Serialize(new { category.Name, category.ParentCategoryId })
        });
        await _db.SaveChangesAsync(cancellationToken);
        return new CategoryResponse(category.Id, category.Name, category.ParentCategoryId);
    }
}
