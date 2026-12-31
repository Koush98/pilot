using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Pos.Application.Common;
using Pos.Domain.Common;
using Pos.Infrastructure.Persistence;

namespace Pos.Application.Catalog;

public sealed class ProductService
{
    private readonly CommerceDbContext _db;
    private readonly ITenantContext _tenant;

    public ProductService(CommerceDbContext db, ITenantContext tenant)
    {
        _db = db;
        _tenant = tenant;
    }

    public async Task<ProductFilterOptionsResponse> FilterOptionsAsync(CancellationToken cancellationToken)
    {
        var products = _db.Products.AsNoTracking().Where(p => p.TenantId == _tenant.TenantId && p.IsActive);
        var categories = await _db.Categories.AsNoTracking()
            .Where(c => c.TenantId == _tenant.TenantId && products.Any(p => p.CategoryId == c.Id))
            .OrderBy(c => c.Name).Select(c => new CategoryResponse(c.Id, c.Name, c.ParentCategoryId)).ToArrayAsync(cancellationToken);
        var brands = await products.Where(p => p.Brand != "").Select(p => p.Brand).Distinct().OrderBy(x => x).ToArrayAsync(cancellationToken);
        var units = await products.Where(p => p.UnitOfMeasure != "").Select(p => p.UnitOfMeasure).Distinct().OrderBy(x => x).ToArrayAsync(cancellationToken);
        return new ProductFilterOptionsResponse(categories, brands, units);
    }

    public async Task<PagedResponse<ProductResponse>> ListAsync(string? q, string? barcode, string? sku, Guid? categoryId, string? brand, string? unit, Guid? taxCategoryId, int page, int pageSize, bool includeInactive, CancellationToken cancellationToken, Guid? locationId = null)
    {
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 100);
        var query = _db.Products.AsNoTracking().Where(p => p.TenantId == _tenant.TenantId && (includeInactive || p.IsActive));

        if (categoryId.HasValue) query = query.Where(p => p.CategoryId == categoryId.Value);
        if (!string.IsNullOrWhiteSpace(brand)) { var selectedBrand = brand.Trim().ToLowerInvariant(); query = query.Where(p => p.Brand.ToLower() == selectedBrand); }
        if (!string.IsNullOrWhiteSpace(unit)) { var selectedUnit = unit.Trim().ToLowerInvariant(); query = query.Where(p => p.UnitOfMeasure.ToLower() == selectedUnit); }
        if (taxCategoryId.HasValue) query = query.Where(p => p.TaxCategoryId == taxCategoryId.Value);
        if (locationId is { } selectedLocationId)
        {
            var selectedWarehouses = _db.Warehouses.AsNoTracking().Where(w => w.TenantId == _tenant.TenantId && w.LocationId == selectedLocationId).Select(w => w.Id);
            var stockedProducts = _db.InventoryTransactions.AsNoTracking().Where(t => t.TenantId == _tenant.TenantId && selectedWarehouses.Contains(t.WarehouseId))
                .GroupBy(t => t.ProductId).Where(group => group.Sum(t => t.QuantityDelta) > 0).Select(group => group.Key);
            query = query.Where(product => stockedProducts.Contains(product.Id));
        }

        if (!string.IsNullOrWhiteSpace(barcode))
        {
            var exactBarcode = barcode.Trim();
            query = query.Where(p => p.Barcode == exactBarcode);
        }

        if (!string.IsNullOrWhiteSpace(sku))
        {
            var exactSku = sku.Trim();
            query = query.Where(p => p.Sku == exactSku);
        }

        var searchNeedle = string.IsNullOrWhiteSpace(q) ? null : q.Trim().ToLowerInvariant();
        if (searchNeedle is not null)
        {
            var needle = searchNeedle;
            query = query.Where(p => p.Name.ToLower().Contains(needle) || p.Sku.ToLower().Contains(needle) || p.Brand.ToLower().Contains(needle) || p.Size.ToLower().Contains(needle) || p.ItemType.ToLower().Contains(needle) || p.Description.ToLower().Contains(needle) || (p.HsnSac != null && p.HsnSac.ToLower().Contains(needle)) || (p.Barcode != null && p.Barcode.ToLower().Contains(needle)) ||
                _db.Categories.Any(category => category.TenantId == p.TenantId && category.Id == p.CategoryId && category.Name.ToLower().Contains(needle)));
        }

        var total = await query.CountAsync(cancellationToken);
        var ordered = searchNeedle is null
            ? query.OrderBy(p => p.Name)
            : query.OrderByDescending(p => p.Name.ToLower() == searchNeedle || p.Sku.ToLower() == searchNeedle || (p.Barcode != null && p.Barcode.ToLower() == searchNeedle))
                .ThenByDescending(p => p.Name.ToLower().StartsWith(searchNeedle) || p.Sku.ToLower().StartsWith(searchNeedle) || p.Brand.ToLower().StartsWith(searchNeedle))
                .ThenBy(p => p.Name);
        var items = await ordered
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .Select(p => ToResponse(p))
            .ToArrayAsync(cancellationToken);

        return new PagedResponse<ProductResponse>(items, page, pageSize, total);
    }

    public async Task<ProductResponse> CreateAsync(CreateProductRequest request, CancellationToken cancellationToken)
    {
        Validate(request);
        if (!string.IsNullOrWhiteSpace(request.Barcode) && await _db.Products.AnyAsync(p => p.TenantId == _tenant.TenantId && p.Barcode == request.Barcode.Trim(), cancellationToken))
            throw new ConflictException("Barcode already exists for this tenant.");
        var categoryExists = await _db.Categories.AnyAsync(c => c.TenantId == _tenant.TenantId && c.Id == request.CategoryId, cancellationToken);
        var taxExists = await _db.TaxCategories.AnyAsync(t => t.TenantId == _tenant.TenantId && t.Id == request.TaxCategoryId, cancellationToken);
        if (!categoryExists) throw new NotFoundException("Category was not found for this tenant.");
        if (!taxExists) throw new NotFoundException("Tax category was not found for this tenant.");
        if (await _db.Products.AnyAsync(p => p.TenantId == _tenant.TenantId && p.Sku == request.Sku.Trim(), cancellationToken))
        {
            throw new ConflictException("SKU already exists for this tenant.");
        }

        var product = new Product
        {
            Id = Guid.NewGuid(),
            TenantId = _tenant.TenantId,
            CategoryId = request.CategoryId,
            TaxCategoryId = request.TaxCategoryId,
            Name = request.Name.Trim(),
            Sku = request.Sku.Trim(),
            Barcode = string.IsNullOrWhiteSpace(request.Barcode) ? NewInternalBarcode() : request.Barcode.Trim(),
            HsnSac = string.IsNullOrWhiteSpace(request.HsnSac) ? null : request.HsnSac.Trim(),
            UnitOfMeasure = request.UnitOfMeasure.Trim(),
            PriceAmount = Money.Round(request.Price),
            Brand = Clean(request.Brand), Size = Clean(request.Size), ItemType = Clean(request.Type), Description = Clean(request.Description),
            BuyingPriceAmount = Money.Round(request.BuyingPrice), UnitMultiple = request.UnitMultiple,
            Currency = request.Currency.Trim().ToUpperInvariant(),
            IsStockTracked = request.IsStockTracked,
            IsActive = true
        };

        _db.Products.Add(product);
        _db.AuditLogs.Add(Audit("ProductCreated", "Product", product.Id, null, product));
        _db.OutboxEvents.Add(Outbox("ProductCreated", product));
        await _db.SaveChangesAsync(cancellationToken);
        return ToResponse(product);
    }

    public async Task<IReadOnlyList<ProductResponse>> CreateBulkAsync(CreateProductRequest[]? requests, CancellationToken cancellationToken)
    {
        if (requests is null || requests.Length is < 1 or > 100)
            throw new AppValidationException(new Dictionary<string, string[]> { ["items"] = ["Supply between 1 and 100 products."] });

        var skus = new HashSet<string>(StringComparer.Ordinal);
        var barcodes = new HashSet<string>(StringComparer.Ordinal);
        foreach (var request in requests)
        {
            if (request is null) throw new AppValidationException(new Dictionary<string, string[]> { ["items"] = ["Products cannot be null."] });
            Validate(request);
            if (!skus.Add(request.Sku.Trim())) throw new ConflictException("Duplicate SKU in this batch.");
            if (!string.IsNullOrWhiteSpace(request.Barcode) && !barcodes.Add(request.Barcode.Trim()))
                throw new ConflictException("Duplicate barcode in this batch.");
        }

        if (await _db.Products.AnyAsync(p => p.TenantId == _tenant.TenantId && skus.Contains(p.Sku), cancellationToken))
            throw new ConflictException("A SKU already exists for this tenant.");
        if (barcodes.Count > 0 && await _db.Products.AnyAsync(p => p.TenantId == _tenant.TenantId && p.Barcode != null && barcodes.Contains(p.Barcode), cancellationToken))
            throw new ConflictException("A barcode already exists for this tenant.");

        var categoryIds = requests.Select(r => r.CategoryId).Distinct().ToArray();
        var taxIds = requests.Select(r => r.TaxCategoryId).Distinct().ToArray();
        if (await _db.Categories.CountAsync(c => c.TenantId == _tenant.TenantId && categoryIds.Contains(c.Id), cancellationToken) != categoryIds.Length)
            throw new NotFoundException("A category was not found for this tenant.");
        if (await _db.TaxCategories.CountAsync(t => t.TenantId == _tenant.TenantId && taxIds.Contains(t.Id), cancellationToken) != taxIds.Length)
            throw new NotFoundException("A tax category was not found for this tenant.");

        var products = requests.Select(request => new Product
        {
            Id = Guid.NewGuid(), TenantId = _tenant.TenantId, CategoryId = request.CategoryId,
            TaxCategoryId = request.TaxCategoryId, Name = request.Name.Trim(), Sku = request.Sku.Trim(),
            Barcode = string.IsNullOrWhiteSpace(request.Barcode) ? NewInternalBarcode() : request.Barcode.Trim(),
            HsnSac = string.IsNullOrWhiteSpace(request.HsnSac) ? null : request.HsnSac.Trim(),
            UnitOfMeasure = request.UnitOfMeasure.Trim(), PriceAmount = Money.Round(request.Price),
            Currency = request.Currency.Trim().ToUpperInvariant(), IsStockTracked = request.IsStockTracked, IsActive = true,
            Brand = Clean(request.Brand), Size = Clean(request.Size), ItemType = Clean(request.Type), Description = Clean(request.Description), BuyingPriceAmount = Money.Round(request.BuyingPrice), UnitMultiple = request.UnitMultiple
        }).ToArray();
        foreach (var product in products)
        {
            _db.Products.Add(product);
            _db.AuditLogs.Add(Audit("ProductCreated", "Product", product.Id, null, product));
            _db.OutboxEvents.Add(Outbox("ProductCreated", product));
        }
        await _db.SaveChangesAsync(cancellationToken);
        return products.Select(ToResponse).ToArray();
    }

    public async Task<ProductResponse> UpdateAsync(Guid id, UpdateProductRequest request, CancellationToken cancellationToken)
    {
        Validate(request);
        var product = await _db.Products.SingleOrDefaultAsync(p => p.TenantId == _tenant.TenantId && p.Id == id, cancellationToken)
            ?? throw new NotFoundException("Product was not found for this tenant.");

        var categoryExists = await _db.Categories.AnyAsync(c => c.TenantId == _tenant.TenantId && c.Id == request.CategoryId, cancellationToken);
        var taxExists = await _db.TaxCategories.AnyAsync(t => t.TenantId == _tenant.TenantId && t.Id == request.TaxCategoryId, cancellationToken);
        if (!categoryExists) throw new NotFoundException("Category was not found for this tenant.");
        if (!taxExists) throw new NotFoundException("Tax category was not found for this tenant.");

        var sku = request.Sku.Trim();
        var barcode = string.IsNullOrWhiteSpace(request.Barcode) ? product.Barcode ?? NewInternalBarcode() : request.Barcode.Trim();
        if (await _db.Products.AnyAsync(p => p.TenantId == _tenant.TenantId && p.Id != id && p.Sku == sku, cancellationToken))
        {
            throw new ConflictException("SKU already exists for this tenant.");
        }

        if (barcode is not null && await _db.Products.AnyAsync(p => p.TenantId == _tenant.TenantId && p.Id != id && p.Barcode == barcode, cancellationToken))
        {
            throw new ConflictException("Barcode already exists for this tenant.");
        }

        var before = new { product.Name, product.Sku, product.Barcode, product.PriceAmount, product.IsActive };
        product.CategoryId = request.CategoryId;
        product.TaxCategoryId = request.TaxCategoryId;
        product.Name = request.Name.Trim();
        product.Sku = sku;
        product.Barcode = barcode;
        product.HsnSac = string.IsNullOrWhiteSpace(request.HsnSac) ? null : request.HsnSac.Trim();
        product.UnitOfMeasure = request.UnitOfMeasure.Trim();
        product.PriceAmount = Money.Round(request.Price);
        product.Brand = Clean(request.Brand); product.Size = Clean(request.Size); product.ItemType = Clean(request.Type); product.Description = Clean(request.Description);
        product.BuyingPriceAmount = Money.Round(request.BuyingPrice); product.UnitMultiple = request.UnitMultiple;
        product.Currency = request.Currency.Trim().ToUpperInvariant();
        product.IsStockTracked = request.IsStockTracked;
        product.IsActive = request.IsActive;

        _db.AuditLogs.Add(Audit("ProductUpdated", "Product", product.Id, before, product));
        _db.OutboxEvents.Add(Outbox("ProductUpdated", product));
        await _db.SaveChangesAsync(cancellationToken);
        return ToResponse(product);
    }

    public async Task<ProductResponse> SetActiveAsync(Guid id, bool isActive, CancellationToken cancellationToken)
    {
        var product = await _db.Products.SingleOrDefaultAsync(p => p.TenantId == _tenant.TenantId && p.Id == id, cancellationToken)
            ?? throw new NotFoundException("Product was not found for this tenant.");
        var before = new { product.IsActive };
        product.IsActive = isActive;
        _db.AuditLogs.Add(Audit(isActive ? "ProductActivated" : "ProductDeactivated", "Product", product.Id, before, product));
        _db.OutboxEvents.Add(Outbox(isActive ? "ProductActivated" : "ProductDeactivated", product));
        await _db.SaveChangesAsync(cancellationToken);
        return ToResponse(product);
    }

    private static ProductResponse ToResponse(Product p) => new(p.Id, p.CategoryId, p.TaxCategoryId, p.Name, p.Sku, p.Barcode, p.HsnSac, p.UnitOfMeasure, p.PriceAmount, p.Currency, p.IsStockTracked, p.IsActive, p.Brand, p.Size, p.ItemType, p.Description, p.BuyingPriceAmount, p.UnitMultiple);

    private static string Clean(string? value) => value?.Trim() ?? string.Empty;

    private static void Validate(CreateProductRequest request)
    {
        var errors = new Dictionary<string, string[]>();
        if (string.IsNullOrWhiteSpace(request.Name)) errors["name"] = ["Name is required."];
        if (string.IsNullOrWhiteSpace(request.Sku)) errors["sku"] = ["SKU is required."];
        if (string.IsNullOrWhiteSpace(request.UnitOfMeasure)) errors["unitOfMeasure"] = ["Unit of measure is required."];
        if (request.Price < 0) errors["price"] = ["Price cannot be negative."];
        if (request.BuyingPrice < 0) errors["buyingPrice"] = ["Buying price cannot be negative."];
        if (request.UnitMultiple <= 0) errors["unitMultiple"] = ["Unit multiple must be greater than zero."];
        ValidateStorageLimits(request.Name, request.Sku, request.Barcode, request.HsnSac, request.UnitOfMeasure, request.Brand, request.Size, request.Type, request.Description, request.Price, request.BuyingPrice, request.UnitMultiple, errors);
        if (!string.Equals(request.Currency, "INR", StringComparison.OrdinalIgnoreCase)) errors["currency"] = ["Only INR is supported in Phase 1."];
        if (errors.Count > 0) throw new AppValidationException(errors);
    }

    private static void Validate(UpdateProductRequest request)
    {
        var errors = new Dictionary<string, string[]>();
        if (string.IsNullOrWhiteSpace(request.Name)) errors["name"] = ["Name is required."];
        if (string.IsNullOrWhiteSpace(request.Sku)) errors["sku"] = ["SKU is required."];
        if (string.IsNullOrWhiteSpace(request.UnitOfMeasure)) errors["unitOfMeasure"] = ["Unit of measure is required."];
        if (request.Price < 0) errors["price"] = ["Price cannot be negative."];
        if (request.BuyingPrice < 0) errors["buyingPrice"] = ["Buying price cannot be negative."];
        if (request.UnitMultiple <= 0) errors["unitMultiple"] = ["Unit multiple must be greater than zero."];
        ValidateStorageLimits(request.Name, request.Sku, request.Barcode, request.HsnSac, request.UnitOfMeasure, request.Brand, request.Size, request.Type, request.Description, request.Price, request.BuyingPrice, request.UnitMultiple, errors);
        if (!string.Equals(request.Currency, "INR", StringComparison.OrdinalIgnoreCase)) errors["currency"] = ["Only INR is supported in Phase 2."];
        if (errors.Count > 0) throw new AppValidationException(errors);
    }

    private static void ValidateStorageLimits(string? name, string? sku, string? barcode, string? hsn, string? unit, string? brand, string? size, string? type, string? description, decimal price, decimal buyingPrice, decimal unitMultiple, Dictionary<string, string[]> errors)
    {
        if (name?.Trim().Length > 240) errors["name"] = ["Name must be at most 240 characters."];
        if (sku?.Trim().Length > 80) errors["sku"] = ["SKU must be at most 80 characters."];
        if (barcode?.Trim().Length > 80) errors["barcode"] = ["Barcode must be at most 80 characters."];
        if (hsn?.Trim().Length > 16) errors["hsnSac"] = ["HSN/SAC must be at most 16 characters."];
        if (unit?.Trim().Length > 24) errors["unitOfMeasure"] = ["Unit must be at most 24 characters."];
        if (brand?.Trim().Length > 160) errors["brand"] = ["Brand must be at most 160 characters."];
        if (size?.Trim().Length > 100) errors["size"] = ["Size must be at most 100 characters."];
        if (type?.Trim().Length > 100) errors["type"] = ["Type must be at most 100 characters."];
        if (description?.Trim().Length > 500) errors["description"] = ["Description must be at most 500 characters."];
        if (buyingPrice > 9999999999999999.99m) errors["buyingPrice"] = ["Buying price is too large."];
        if (unitMultiple > 999999999999999.999m) errors["unitMultiple"] = ["Unit multiple is too large."];
        if (price > 9999999999999999.99m) errors["price"] = ["Price is too large."];
    }

    // A store-internal Code 128 value, not a GS1 retail product identifier.
    private static string NewInternalBarcode() => $"PLT{Guid.NewGuid():N}"[..23].ToUpperInvariant();

    private AuditLog Audit(string action, string entityName, Guid entityId, object? before, object after) => new()
    {
        Id = Guid.NewGuid(),
        TenantId = _tenant.TenantId,
        ActorUserId = _tenant.UserId,
        Action = action,
        EntityName = entityName,
        EntityId = entityId,
        OccurredAtUtc = DateTimeOffset.UtcNow,
        BeforeJson = before is null ? null : JsonSerializer.Serialize(before),
        AfterJson = JsonSerializer.Serialize(after)
    };

    private OutboxEvent Outbox(string eventType, object payload)
    {
        _db.ChangeTracker.DetectChanges();
        var json = JsonSerializer.SerializeToNode(payload)!;
        if (payload is Product product && _db.Entry(product).State == EntityState.Modified)
            json["Version"] = product.Version + 1;
        return new OutboxEvent
        {
            Id = Guid.NewGuid(), TenantId = _tenant.TenantId, EventType = eventType,
            PayloadJson = json.ToJsonString(), OccurredAtUtc = DateTimeOffset.UtcNow
        };
    }
}
