using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Pos.Application.Auth;
using Pos.Application.Catalog;
using Pos.Application.Common;
using Pos.Application.Inventory;
using Pos.Application.Liquor;
using Pos.Application.Sales;
using Pos.Application.Tenancy;
using Pos.Domain.Sales;
using Pos.Infrastructure.Persistence;
using Xunit;

namespace Pos.Postgres.Tests;

[Collection(PostgresCollection.Name)]
public sealed class LiquorWorkflowTests
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter() } };

    [Fact]
    public async Task Receipt_transfer_breakage_and_sale_reconcile_the_visible_legacy_stock_equation()
    {
        await using var factory = await PostgresTestAppFactory.CreateAsync(); using var client = await Login(factory);
        var (boot, product, profile) = await Setup(client);
        var destination = Guid.NewGuid();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<CommerceDbContext>();
            db.Warehouses.Add(new Warehouse { Id = destination, TenantId = boot.TenantId, LocationId = boot.LocationId, Name = "Godown", Code = "GODOWN" }); await db.SaveChangesAsync();
        }
        var receipt = Command(boot, product.Id, "PurchaseReceipt", 2, 3, 1);
        var beforeReceipt = DateTimeOffset.UtcNow;
        var doc = await Post<StockDocumentResponse>(client, "/api/v1/liquor/documents", receipt);
        Assert.Equal(28, Assert.Single(doc.Lines).Bottles);
        Assert.True((await Post<StockDocumentResponse>(client, "/api/v1/liquor/documents", receipt)).IdempotentReplay);
        Assert.Equal(HttpStatusCode.Conflict, (await client.PostAsJsonAsync("/api/v1/liquor/documents", receipt with { Reason = "Changed" }, Json)).StatusCode);
        await Post<StockDocumentResponse>(client, "/api/v1/liquor/documents", Command(boot, product.Id, "Transfer", 1, 0, 0) with { DestinationWarehouseId = destination });
        await Post<StockDocumentResponse>(client, "/api/v1/liquor/documents", Command(boot, product.Id, "Breakage", 0, 2, 0));
        await Post<SaleResponse>(client, "/api/v1/sales/complete", new CompleteSaleRequest(boot.LocationId, boot.TerminalId, null, Guid.NewGuid(), [new(product.Id, 3, 0)], [new(PaymentMethod.Cash, 30, 50, null)]));
        var date = DateOnly.FromDateTime(DateTime.UtcNow);
        var book = (await client.GetFromJsonAsync<StockBookRow[]>($"/api/v1/liquor/stock-book?warehouseId={boot.WarehouseId}&from={date:yyyy-MM-dd}&to={date:yyyy-MM-dd}", Json))!;
        var row = Assert.Single(book); Assert.Equal(28, row.Receipts); Assert.Equal(12, row.TransferOut); Assert.Equal(2, row.Breakage); Assert.Equal(3, row.Sales); Assert.Equal(11, row.Closing);
        var destinationBook = (await client.GetFromJsonAsync<StockBookRow[]>($"/api/v1/liquor/stock-book?warehouseId={destination}&from={date:yyyy-MM-dd}&to={date:yyyy-MM-dd}", Json))!;
        Assert.Equal(12, Assert.Single(destinationBook).Closing);
        Assert.Equal(HttpStatusCode.Conflict, (await client.PutAsJsonAsync($"/api/v1/liquor/items/{product.Id}", new LiquorProfileRequest("Brand", "Maker", "FL", 750, 24, "EX", profile.Version), Json)).StatusCode);
        await using var verify = factory.Services.CreateAsyncScope(); var context = verify.ServiceProvider.GetRequiredService<CommerceDbContext>();
        Assert.Equal(23, await context.InventoryTransactions.Where(i => i.ProductId == product.Id).SumAsync(i => i.QuantityDelta));
        Assert.Equal(3, await context.LiquorStockDocuments.CountAsync()); Assert.Equal(3, await context.AuditLogs.CountAsync(a => a.Action == "LiquorStockRecorded"));
        Assert.Equal(12, (await context.LiquorStockLines.SingleAsync(l => l.DocumentId == doc.Id)).PackSize);
        var movements = await context.InventoryTransactions.Where(i => i.SourceDocumentType == "LiquorStockDocument" && i.ProductId == product.Id).ToArrayAsync();
        Assert.All(movements, movement => Assert.True(movement.OccurredAtUtc >= beforeReceipt));
    }

    [Fact]
    public async Task Competing_issues_cannot_consume_the_same_bottles_and_failed_documents_roll_back()
    {
        await using var factory = await PostgresTestAppFactory.CreateAsync(); using var client = await Login(factory);
        var (boot, product, _) = await Setup(client);
        await Post<StockDocumentResponse>(client, "/api/v1/liquor/documents", Command(boot, product.Id, "PurchaseReceipt", 0, 1, 0));
        var a = Command(boot, product.Id, "Breakage", 0, 1, 0);
        var results = await Task.WhenAll(client.PostAsJsonAsync("/api/v1/liquor/documents", a, Json), client.PostAsJsonAsync("/api/v1/liquor/documents", a with { ClientGeneratedId = Guid.NewGuid() }, Json));
        Assert.Single(results, r => r.IsSuccessStatusCode); Assert.Single(results, r => r.StatusCode == HttpStatusCode.Conflict);
        await using var scope = factory.Services.CreateAsyncScope(); var db = scope.ServiceProvider.GetRequiredService<CommerceDbContext>();
        Assert.Equal(2, await db.LiquorStockDocuments.CountAsync()); Assert.Equal(0, await db.InventoryTransactions.Where(i => i.ProductId == product.Id).SumAsync(i => i.QuantityDelta));
    }

    [Fact]
    public async Task Identical_simultaneous_receipts_commit_one_stock_movement()
    {
        await using var factory = await PostgresTestAppFactory.CreateAsync(); using var client = await Login(factory);
        var (boot, product, _) = await Setup(client); var r = Command(boot, product.Id, "PurchaseReceipt", 1, 0, 1);
        var docs = await Task.WhenAll(Post<StockDocumentResponse>(client, "/api/v1/liquor/documents", r), Post<StockDocumentResponse>(client, "/api/v1/liquor/documents", r));
        Assert.Equal(docs[0].Id, docs[1].Id); Assert.Single(docs, d => d.IdempotentReplay);
        await using var scope = factory.Services.CreateAsyncScope(); Assert.Equal(1, await scope.ServiceProvider.GetRequiredService<CommerceDbContext>().InventoryTransactions.CountAsync(i => i.ProductId == product.Id));
    }

    [Fact]
    public async Task Dates_permissions_foreign_references_and_fractional_bottle_bypasses_are_rejected()
    {
        await using var factory = await PostgresTestAppFactory.CreateAsync(); using var client = await Login(factory); using var cashier = await Login(factory, "cashier@example.test");
        var (boot, product, _) = await Setup(client); var r = Command(boot, product.Id, "PurchaseReceipt", 1, 0, 0);
        Assert.Equal(HttpStatusCode.Forbidden, (await cashier.PostAsJsonAsync("/api/v1/liquor/documents", r, Json)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync("/api/v1/liquor/documents", r with { BusinessDate = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(1) }, Json)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync("/api/v1/liquor/documents", r with { FinancialYearEnd = r.BusinessDate.AddDays(-1) }, Json)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync("/api/v1/liquor/documents", r with { Kind = "Breakage", Lines = [new(product.Id, 0, 1, 1)] }, Json)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsJsonAsync("/api/v1/liquor/documents", r with { WarehouseId = Guid.NewGuid() }, Json)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync("/api/v1/inventory/opening-stock", new OpeningStockRequest(boot.LocationId, boot.WarehouseId, product.Id, .5m, 1), Json)).StatusCode);
        await Post<StockDocumentResponse>(client, "/api/v1/liquor/documents", r);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync("/api/v1/sales/complete", new CompleteSaleRequest(boot.LocationId, boot.TerminalId, null, Guid.NewGuid(), [new(product.Id, .5m, 0)], [new(PaymentMethod.Cash, 5, 5, null)]), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync("/api/v1/inventory/adjustments", new StockAdjustmentRequest(boot.LocationId, boot.WarehouseId, product.Id, .5m, null, Pos.Domain.Inventory.InventoryTransactionType.AdjustmentDecrease, "Fraction"), Json)).StatusCode);
    }

    [Fact]
    public async Task Foreign_warehouse_and_partial_document_failure_leave_no_posting()
    {
        await using var factory = await PostgresTestAppFactory.CreateAsync(); using var client = await Login(factory);
        var (boot, product, _) = await Setup(client);
        var other = Guid.NewGuid(); var organization = Guid.NewGuid(); var business = Guid.NewGuid(); var location = Guid.NewGuid(); var warehouse = Guid.NewGuid();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<CommerceDbContext>();
            db.Tenants.Add(new Tenant { Id = other, Name = "Other", Status = Pos.Domain.Tenancy.TenantStatus.Active });
            db.Organizations.Add(new Organization { Id = organization, TenantId = other, Name = "Other", LegalName = "Other" });
            db.Businesses.Add(new Business { Id = business, TenantId = other, OrganizationId = organization, Name = "Other" });
            db.Locations.Add(new Location { Id = location, TenantId = other, OrganizationId = organization, BusinessId = business, Name = "Other", Code = "OTHER", StateCode = "19" });
            db.Warehouses.Add(new Warehouse { Id = warehouse, TenantId = other, LocationId = location, Name = "Other", Code = "OTHER" }); await db.SaveChangesAsync();
        }
        var r = Command(boot, product.Id, "PurchaseReceipt", 1, 0, 0);
        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsJsonAsync("/api/v1/liquor/documents", r with { WarehouseId = warehouse }, Json)).StatusCode);
        Assert.DoesNotContain((await client.GetFromJsonAsync<LiquorWarehouseResponse[]>("/api/v1/liquor/warehouses", Json))!, w => w.Id == warehouse);
        Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsJsonAsync("/api/v1/liquor/documents", r with { Lines = [new(product.Id, 1, 0, 0), new(Guid.NewGuid(), 1, 0, 0)] }, Json)).StatusCode);
        await using var verify = factory.Services.CreateAsyncScope(); var context = verify.ServiceProvider.GetRequiredService<CommerceDbContext>();
        Assert.Empty(await context.LiquorStockDocuments.ToArrayAsync()); Assert.Empty(await context.LiquorStockLines.ToArrayAsync());
        Assert.False(await context.InventoryTransactions.AnyAsync(i => i.ProductId == product.Id)); Assert.False(await context.AuditLogs.AnyAsync(a => a.Action == "LiquorStockRecorded"));
    }

    private static StockDocumentRequest Command(BootstrapResponse b, Guid product, string kind, int cases, int loose, int free)
    {
        var date = DateOnly.FromDateTime(DateTime.UtcNow);
        return new(b.TerminalId, Guid.NewGuid(), kind, b.WarehouseId, null, date, new(date.Year, 1, 1), new(date.Year, 12, 31), "Supplier", "INV-1", "TP-1", "Source-derived workflow test", [new(product, cases, loose, free)]);
    }
    private static async Task<(BootstrapResponse, ProductResponse, LiquorItemResponse)> Setup(HttpClient client)
    {
        var b = (await client.GetFromJsonAsync<BootstrapResponse>("/api/v1/tenancy/bootstrap", Json))!;
        var milk = (await client.GetFromJsonAsync<PagedResponse<ProductResponse>>("/api/v1/products?sku=MILK-1L", Json))!.Items.Single();
        var p = await Post<ProductResponse>(client, "/api/v1/products", new CreateProductRequest(milk.CategoryId, milk.TaxCategoryId, "Liquor test", $"L-{Guid.NewGuid():N}", null, "", "bottle", 10, "INR", true));
        var response = await client.PutAsJsonAsync($"/api/v1/liquor/items/{p.Id}", new LiquorProfileRequest("Brand", "Maker", "FL", 750, 12, "EX", null), Json);
        Assert.True(response.IsSuccessStatusCode, await response.Content.ReadAsStringAsync()); return (b, p, (await response.Content.ReadFromJsonAsync<LiquorItemResponse>(Json))!);
    }
    private static async Task<T> Post<T>(HttpClient client, string path, object body)
    { var r = await client.PostAsJsonAsync(path, body, Json); Assert.True(r.IsSuccessStatusCode, await r.Content.ReadAsStringAsync()); return (await r.Content.ReadFromJsonAsync<T>(Json))!; }
    private static async Task<HttpClient> Login(PostgresTestAppFactory f, string email = "admin@example.test")
    { var client = f.CreateClient(); var auth = await Post<LoginResponse>(client, "/api/v1/auth/login", new LoginRequest(email, "ChangeMe123!")); client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", auth.AccessToken); return client; }
}
