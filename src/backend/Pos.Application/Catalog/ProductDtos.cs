namespace Pos.Application.Catalog;

public sealed record CategoryResponse(Guid Id, string Name, Guid? ParentCategoryId);
public sealed record ProductFilterOptionsResponse(IReadOnlyList<CategoryResponse> Categories, IReadOnlyList<string> Brands, IReadOnlyList<string> Units);
public sealed record CreateCategoryRequest(string Name, Guid? ParentCategoryId = null);
public sealed record ProductResponse(Guid Id, Guid CategoryId, Guid TaxCategoryId, string Name, string Sku, string? Barcode, string? HsnSac, string UnitOfMeasure, decimal Price, string Currency, bool IsStockTracked, bool IsActive, string Brand, string Size, string Type, string Description, decimal BuyingPrice, decimal UnitMultiple);
public sealed record CreateProductRequest(Guid CategoryId, Guid TaxCategoryId, string Name, string Sku, string? Barcode, string? HsnSac, string UnitOfMeasure, decimal Price, string Currency, bool IsStockTracked, string? Brand = null, string? Size = null, string? Type = null, string? Description = null, decimal BuyingPrice = 0m, decimal UnitMultiple = 1m);
public sealed record UpdateProductRequest(Guid CategoryId, Guid TaxCategoryId, string Name, string Sku, string? Barcode, string? HsnSac, string UnitOfMeasure, decimal Price, string Currency, bool IsStockTracked, bool IsActive, string? Brand = null, string? Size = null, string? Type = null, string? Description = null, decimal BuyingPrice = 0m, decimal UnitMultiple = 1m);
