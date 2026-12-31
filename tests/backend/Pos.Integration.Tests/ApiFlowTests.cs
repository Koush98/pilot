using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Pos.Application.Auth;
using Pos.Application.Catalog;
using Pos.Application.Customers;
using Pos.Application.Inventory;
using Pos.Application.Reporting;
using Pos.Application.Sales;
using Pos.Application.Tenancy;
using Pos.Domain.Sales;
using Pos.Infrastructure.Persistence;

namespace Pos.Integration.Tests;

public sealed class ApiFlowTests
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter() }
    };

    [Fact]
    public async Task Package_billing_validates_factor_and_persists_base_stock_and_package_snapshot()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", await LoginAsync(client));
        var boot = (await client.GetFromJsonAsync<BootstrapResponse>("/api/v1/tenancy/bootstrap", JsonOptions))!;
        var milk = (await client.GetFromJsonAsync<PagedResponse<ProductResponse>>("/api/v1/products"))!.Items.Single(p => p.Sku == "MILK-1L");
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<CommerceDbContext>();
            var product = await db.Products.SingleAsync(p => p.Id == milk.Id);
            product.UnitMultiple = 6;
            await db.SaveChangesAsync();
        }
        var before = (await client.GetFromJsonAsync<StockBalanceResponse[]>("/api/v1/inventory/balances"))!.Single(x => x.ProductId == milk.Id).QuantityOnHand;
        var command = new CompleteSaleRequest(boot.LocationId, boot.TerminalId, null, Guid.NewGuid(),
            [new CompleteSaleLineRequest(milk.Id, 7, 0, PackageQuantity: 1, ExpectedPackageFactor: 6)],
            [new CompleteSalePaymentRequest(PaymentMethod.Cash, 476, 476, null)]);
        var staleTotal = command with { ExpectedGrandTotal = 475 };
        Assert.Equal(HttpStatusCode.Conflict, (await client.PostAsJsonAsync("/api/v1/sales/complete", staleTotal)).StatusCode);
        var stale = command with { Lines = [new CompleteSaleLineRequest(milk.Id, 7, 0, PackageQuantity: 1, ExpectedPackageFactor: 5)] };
        Assert.Equal(HttpStatusCode.Conflict, (await client.PostAsJsonAsync("/api/v1/sales/complete", stale)).StatusCode);
        var fractional = command with { Lines = [new CompleteSaleLineRequest(milk.Id, 7, 0, PackageQuantity: .5m, ExpectedPackageFactor: 6)] };
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync("/api/v1/sales/complete", fractional)).StatusCode);
        var response = await client.PostAsJsonAsync("/api/v1/sales/complete", command);
        response.EnsureSuccessStatusCode();
        var saved = (await response.Content.ReadFromJsonAsync<SaleResponse>(JsonOptions))!;
        var line = Assert.Single(saved.Lines);
        Assert.Equal(7m, line.Quantity);
        Assert.Equal(1m, line.PackageQuantity);
        Assert.Equal(6m, line.PackageFactor);
        Assert.Equal(476m, saved.GrandTotal);
        var replay = (await (await client.PostAsJsonAsync("/api/v1/sales/complete", command)).Content.ReadFromJsonAsync<SaleResponse>(JsonOptions))!;
        Assert.True(replay.IdempotentReplay);
        Assert.Equal(saved.Id, replay.Id);
        Assert.Equal(1m, Assert.Single(replay.Lines).PackageQuantity);
        var after = (await client.GetFromJsonAsync<StockBalanceResponse[]>("/api/v1/inventory/balances"))!.Single(x => x.ProductId == milk.Id).QuantityOnHand;
        Assert.Equal(before - 7, after);
    }

    [Fact]
    public async Task Products_get_unique_internal_barcodes_when_missing_and_keep_supplied_codes()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", await LoginAsync(client));
        var milk = (await client.GetFromJsonAsync<PagedResponse<ProductResponse>>("/api/v1/products"))!.Items.Single(p => p.Sku == "MILK-1L");
        CreateProductRequest Item(string sku, string? barcode) => new(milk.CategoryId, milk.TaxCategoryId, "Barcode test", sku, barcode, null, "pc", 25, "INR", true);
        var oneResponse = await client.PostAsJsonAsync("/api/v1/products", Item("AUTO-ONE", null));
        oneResponse.EnsureSuccessStatusCode();
        var one = (await oneResponse.Content.ReadFromJsonAsync<ProductResponse>())!;
        Assert.Matches("^PLT[0-9A-F]{20}$", one.Barcode!);
        var bulkResponse = await client.PostAsJsonAsync("/api/v1/products/bulk", new[] { Item("AUTO-TWO", ""), Item("EXTERNAL", "8901234567890") });
        bulkResponse.EnsureSuccessStatusCode();
        var bulk = (await bulkResponse.Content.ReadFromJsonAsync<ProductResponse[]>())!;
        Assert.Matches("^PLT[0-9A-F]{20}$", bulk[0].Barcode!);
        Assert.NotEqual(one.Barcode, bulk[0].Barcode);
        Assert.Equal("8901234567890", bulk[1].Barcode);
        var exact = (await client.GetFromJsonAsync<PagedResponse<ProductResponse>>($"/api/v1/products?barcode={one.Barcode}"))!;
        Assert.Equal(one.Id, Assert.Single(exact.Items).Id);
        Assert.Equal(HttpStatusCode.Conflict, (await client.PostAsJsonAsync("/api/v1/products", Item("DUPLICATE", one.Barcode))).StatusCode);
    }

    [Fact]
    public async Task Purchase_batch_reports_each_result_and_retry_does_not_duplicate_stock()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", await LoginAsync(client));
        var boot = (await client.GetFromJsonAsync<BootstrapResponse>("/api/v1/tenancy/bootstrap", JsonOptions))!;
        var milk = (await client.GetFromJsonAsync<PagedResponse<ProductResponse>>("/api/v1/products"))!.Items.Single(p => p.Sku == "MILK-1L");
        var valid = new PurchaseReceiptRequest(Guid.NewGuid(), boot.LocationId, boot.WarehouseId, "Supplier", "BULK-1", new(2026, 1, 2), [new(milk.Id, 5, 40)]);
        var invalid = valid with { ClientGeneratedId = Guid.NewGuid(), Lines = [new(milk.Id, 0, 40)] };
        var duplicate = await client.PostAsJsonAsync("/api/v1/purchases/bulk", new[] { valid, valid });
        Assert.Equal(HttpStatusCode.BadRequest, duplicate.StatusCode);
        var first = await client.PostAsJsonAsync("/api/v1/purchases/bulk", new[] { valid, invalid });
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        var results = (await first.Content.ReadFromJsonAsync<Pos.Api.PurchaseBatchItemResult[]>())!;
        Assert.Equal("created", results[0].Status); Assert.Equal("invalid", results[1].Status);
        var second = await client.PostAsJsonAsync("/api/v1/purchases/bulk", new[] { valid, invalid });
        results = (await second.Content.ReadFromJsonAsync<Pos.Api.PurchaseBatchItemResult[]>())!;
        Assert.Equal("replayed", results[0].Status); Assert.Equal("invalid", results[1].Status);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<CommerceDbContext>();
        Assert.Equal(1, await db.PurchaseReceipts.CountAsync());
        Assert.Equal(1, await db.InventoryTransactions.CountAsync(x => x.SourceDocumentType == "PurchaseReceipt"));
    }

    [Fact]
    public async Task Purchase_receipt_adds_stock_once_and_rejects_changed_retries()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", await LoginAsync(client));
        var boot = (await client.GetFromJsonAsync<BootstrapResponse>("/api/v1/tenancy/bootstrap", JsonOptions))!;
        var milk = (await client.GetFromJsonAsync<PagedResponse<ProductResponse>>("/api/v1/products"))!.Items.Single(p => p.Sku == "MILK-1L");
        var request = new PurchaseReceiptRequest(Guid.NewGuid(), boot.LocationId, boot.WarehouseId, "Supplier", "INV-01", new DateOnly(2026, 1, 2), [new(milk.Id, 5, 40)]);
        using var cashier = factory.CreateClient();
        var cashierLogin = await cashier.PostAsJsonAsync("/api/v1/auth/login", new LoginRequest("cashier@example.test", "ChangeMe123!"));
        cashier.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", (await cashierLogin.Content.ReadFromJsonAsync<TestLoginResponse>(JsonOptions))!.AccessToken);
        Assert.Equal(HttpStatusCode.Forbidden, (await cashier.PostAsJsonAsync("/api/v1/purchases", request)).StatusCode);
        var before = (await client.GetFromJsonAsync<StockBalanceResponse[]>("/api/v1/inventory/balances"))!.Single(x => x.ProductId == milk.Id).QuantityOnHand;
        var invalid = await client.PostAsJsonAsync("/api/v1/purchases", request with { ClientGeneratedId = Guid.NewGuid(), Lines = [new(milk.Id, 5, 40), new(Guid.NewGuid(), 1, 10)] });
        Assert.Equal(HttpStatusCode.NotFound, invalid.StatusCode);
        var created = await client.PostAsJsonAsync("/api/v1/purchases", request);
        Assert.Equal(HttpStatusCode.OK, created.StatusCode);
        var receipt = (await created.Content.ReadFromJsonAsync<PurchaseReceiptResponse>())!;
        Assert.False(receipt.IdempotentReplay);
        var again = await client.PostAsJsonAsync("/api/v1/purchases", request);
        Assert.True((await again.Content.ReadFromJsonAsync<PurchaseReceiptResponse>())!.IdempotentReplay);
        var changed = await client.PostAsJsonAsync("/api/v1/purchases", request with { InvoiceNumber = "DIFFERENT" });
        Assert.Equal(HttpStatusCode.Conflict, changed.StatusCode);
        var after = (await client.GetFromJsonAsync<StockBalanceResponse[]>("/api/v1/inventory/balances"))!.Single(x => x.ProductId == milk.Id).QuantityOnHand;
        Assert.Equal(before + 5, after);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<CommerceDbContext>();
        Assert.Equal(1, await db.InventoryTransactions.CountAsync(x => x.SourceDocumentType == "PurchaseReceipt" && x.SourceDocumentId == receipt.Id));
        Assert.True(await db.AuditLogs.AnyAsync(x => x.EntityId == receipt.Id && x.Action == "PurchaseReceived"));
    }

    [Fact]
    public async Task Bulk_products_are_authorized_and_invalid_batches_do_not_partially_create_items()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var unauthenticated = await client.PostAsJsonAsync("/api/v1/products/bulk", Array.Empty<CreateProductRequest>());
        Assert.Equal(HttpStatusCode.Unauthorized, unauthenticated.StatusCode);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", await LoginAsync(client));
        var products = (await client.GetFromJsonAsync<PagedResponse<ProductResponse>>("/api/v1/products"))!;
        var milk = products.Items.Single(p => p.Sku == "MILK-1L");
        CreateProductRequest Item(string sku) => new(milk.CategoryId, milk.TaxCategoryId, "Hardware item", sku, null, null, "pc", 25, "INR", true);
        var invalid = await client.PostAsJsonAsync("/api/v1/products/bulk", new[] { Item("BULK-1"), Item("MILK-1L") });
        Assert.Equal(HttpStatusCode.Conflict, invalid.StatusCode);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<CommerceDbContext>();
        Assert.False(await db.Products.AnyAsync(p => p.Sku == "BULK-1"));
        var duplicate = await client.PostAsJsonAsync("/api/v1/products/bulk", new[] { Item("BULK-1"), Item("BULK-1") });
        Assert.Equal(HttpStatusCode.Conflict, duplicate.StatusCode);
        var tooLong = await client.PostAsJsonAsync("/api/v1/products/bulk", new[] { Item("BULK-1"), Item(new string('X', 81)) });
        Assert.Equal(HttpStatusCode.BadRequest, tooLong.StatusCode);
        Assert.False(await db.Products.AnyAsync(p => p.Sku == "BULK-1"));
        var valid = await client.PostAsJsonAsync("/api/v1/products/bulk", new[] { Item("BULK-1"), Item("BULK-2") });
        Assert.Equal(HttpStatusCode.OK, valid.StatusCode);
        Assert.Equal(2, await db.Products.CountAsync(p => p.Sku == "BULK-1" || p.Sku == "BULK-2"));
        Assert.Equal(2, await db.AuditLogs.CountAsync(a => a.Action == "ProductCreated"));
    }

    [Fact]
    public async Task Shop_owner_can_create_and_list_tenant_scoped_categories()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await client.PostAsJsonAsync("/api/v1/categories", new CreateCategoryRequest("Electrical"))).StatusCode);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", await LoginAsync(client));

        var created = await client.PostAsJsonAsync("/api/v1/categories", new CreateCategoryRequest("Electrical"));
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var category = (await created.Content.ReadFromJsonAsync<CategoryResponse>(JsonOptions))!;
        var listed = (await client.GetFromJsonAsync<CategoryResponse[]>("/api/v1/categories"))!;
        Assert.Contains(listed, item => item.Id == category.Id && item.Name == "Electrical");
        Assert.Equal(HttpStatusCode.Conflict, (await client.PostAsJsonAsync("/api/v1/categories", new CreateCategoryRequest("Electrical"))).StatusCode);

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<CommerceDbContext>();
        Assert.True(await db.AuditLogs.AnyAsync(entry => entry.Action == "CategoryCreated" && entry.EntityId == category.Id));
    }

    [Fact]
    public async Task Credit_sales_are_rejected_without_recording_a_payment_or_sale()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", await LoginAsync(client));
        var boot = (await client.GetFromJsonAsync<BootstrapResponse>("/api/v1/tenancy/bootstrap", JsonOptions))!;
        var products = (await client.GetFromJsonAsync<PagedResponse<ProductResponse>>("/api/v1/products"))!;
        var milk = products.Items.Single(p => p.Sku == "MILK-1L");
        var command = new CompleteSaleRequest(boot.LocationId, boot.TerminalId, null, Guid.NewGuid(),
            [new CompleteSaleLineRequest(milk.Id, 1, 0)], [new CompleteSalePaymentRequest(PaymentMethod.Credit, 68, 68, null)]);
        var response = await client.PostAsJsonAsync("/api/v1/sales/complete", command);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var heldResponse = await client.PostAsJsonAsync("/api/v1/sales/hold", new HoldSaleRequest(boot.LocationId, boot.TerminalId, null, Guid.NewGuid(), command.Lines));
        heldResponse.EnsureSuccessStatusCode();
        var held = (await heldResponse.Content.ReadFromJsonAsync<SaleResponse>(JsonOptions))!;
        var heldCompletion = await client.PostAsJsonAsync($"/api/v1/sales/{held.Id}/complete-held", new CompleteHeldSaleRequest(command.Payments));
        Assert.Equal(HttpStatusCode.BadRequest, heldCompletion.StatusCode);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<CommerceDbContext>();
        Assert.False(await db.Sales.AnyAsync(s => s.Status == SaleStatus.Completed));
        Assert.Equal(SaleStatus.Held, (await db.Sales.SingleAsync(s => s.Id == held.Id)).Status);
        Assert.False(await db.Payments.AnyAsync());
    }

    [Fact]
    public async Task Hosted_cors_accepts_only_the_configured_origin()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        async Task<HttpResponseMessage> Preflight(string origin)
        {
            using var request = new HttpRequestMessage(HttpMethod.Options, "/api/v1/auth/login");
            request.Headers.Add("Origin", origin);
            request.Headers.Add("Access-Control-Request-Method", "POST");
            request.Headers.Add("Access-Control-Request-Headers", "content-type");
            return await client.SendAsync(request);
        }
        using var allowed = await Preflight("https://shop.pages.dev");
        Assert.Equal("https://shop.pages.dev", Assert.Single(allowed.Headers.GetValues("Access-Control-Allow-Origin")));
        using var denied = await Preflight("https://other.pages.dev");
        Assert.False(denied.Headers.Contains("Access-Control-Allow-Origin"));
    }

    [Fact]
    public async Task AuthenticatedRetailFlowPersistsAuditOutboxInventoryAndIdempotency()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        var token = await LoginAsync(client);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

        var bootstrap = await client.GetFromJsonAsync<BootstrapResponse>("/api/v1/tenancy/bootstrap", JsonOptions);
        Assert.NotNull(bootstrap);

        var products = await client.GetFromJsonAsync<PagedResponse<ProductResponse>>("/api/v1/products");
        var milk = Assert.Single(products!.Items, p => p.Sku == "MILK-1L");
        var customerOptions = await client.GetFromJsonAsync<CustomerOptionResponse[]>("/api/v1/customers/options");
        Assert.Contains(customerOptions!, option => option.IsWalkIn);

        var createdProductResponse = await client.PostAsJsonAsync("/api/v1/products", new CreateProductRequest(
            milk.CategoryId,
            milk.TaxCategoryId,
            "Test Biscuit",
            $"BIS-{Guid.NewGuid():N}",
            "8901999999999",
            "1905",
            "pc",
            25,
            "INR",
            true));
        Assert.Equal(HttpStatusCode.Created, createdProductResponse.StatusCode);

        var customerResponse = await client.PostAsJsonAsync("/api/v1/customers", new CreateCustomerRequest("Test Customer", "+919999999999", "test@example.test", null, "19", 0));
        Assert.Equal(HttpStatusCode.Created, customerResponse.StatusCode);
        var customer = await customerResponse.Content.ReadFromJsonAsync<CustomerResponse>();

        var openingResponse = await client.PostAsJsonAsync("/api/v1/inventory/opening-stock", new OpeningStockRequest(bootstrap!.LocationId, bootstrap.WarehouseId, milk.Id, 5, 40));
        Assert.Equal(HttpStatusCode.Created, openingResponse.StatusCode);

        var balancesBefore = await client.GetFromJsonAsync<StockBalanceResponse[]>("/api/v1/inventory/balances");
        var milkBefore = balancesBefore!.Single(b => b.ProductId == milk.Id).QuantityOnHand;

        var clientGeneratedId = Guid.NewGuid();
        var saleRequest = new CompleteSaleRequest(
            bootstrap.LocationId,
            bootstrap.TerminalId,
            customer!.Id,
            clientGeneratedId,
            [new CompleteSaleLineRequest(milk.Id, 2, 6)],
            [new CompleteSalePaymentRequest(PaymentMethod.Cash, 130, 150, "TEST")]);

        var saleResponse = await client.PostAsJsonAsync("/api/v1/sales/complete", saleRequest);
        Assert.Equal(HttpStatusCode.Created, saleResponse.StatusCode);
        var sale = await saleResponse.Content.ReadFromJsonAsync<SaleResponse>(JsonOptions);
        Assert.NotNull(sale);
        Assert.Equal(130, sale!.GrandTotal);
        Assert.Equal(6.19m, sale.TaxTotal);
        Assert.Equal(3.10m, sale.Lines.Single().CgstAmount);
        Assert.Equal(3.09m, sale.Lines.Single().SgstAmount);
        Assert.NotEqual("", sale.InvoiceNumber);

        var replayResponse = await client.PostAsJsonAsync("/api/v1/sales/complete", saleRequest);
        var replay = await replayResponse.Content.ReadFromJsonAsync<SaleResponse>(JsonOptions);
        Assert.Equal(HttpStatusCode.Created, replayResponse.StatusCode);
        Assert.True(replay!.IdempotentReplay);
        Assert.Equal(sale.Id, replay.Id);
        Assert.Equal(sale.Lines, replay.Lines);
        Assert.Equal(sale.Payments, replay.Payments);
        Assert.Equal(sale.Receipt, replay.Receipt);

        var todayReport = await client.GetFromJsonAsync<TodayReportResponse>("/api/v1/reports/today", JsonOptions);
        Assert.NotNull(todayReport);
        Assert.Equal(1, todayReport.TransactionCount);
        Assert.Equal(130, todayReport.GrossRevenue);
        Assert.Equal(130, todayReport.Revenue);
        Assert.Equal(sale.Lines.Single().TaxableAmount - (2 * milk.BuyingPrice), todayReport.GrossProfit);
        Assert.Equal(2, todayReport.ItemsSold);
        Assert.Equal(130, todayReport.PaymentMix.Single().Amount);

        var balancesAfter = await client.GetFromJsonAsync<StockBalanceResponse[]>("/api/v1/inventory/balances");
        var milkAfter = balancesAfter!.Single(b => b.ProductId == milk.Id).QuantityOnHand;
        Assert.Equal(milkBefore - 2, milkAfter);

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<CommerceDbContext>();
        Assert.Equal(1, await db.Sales.CountAsync(s => s.ClientGeneratedId == clientGeneratedId));
        Assert.True(await db.AuditLogs.AnyAsync(a => a.EntityId == sale.Id && a.Action == "SaleCompleted"));
        Assert.True(await db.OutboxEvents.AnyAsync(e => e.EventType == "SaleCompleted"));
        Assert.True(await db.OutboxEvents.AnyAsync(e => e.EventType == "PaymentRecorded"));
        Assert.True(await db.OutboxEvents.AnyAsync(e => e.EventType == "InventoryReduced"));
    }

    [Fact]
    public async Task InvalidTenantReferenceAndInsufficientInventoryRejectWithoutPartialSale()
    {
        await using var factory = new TestAppFactory();
        using var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", await LoginAsync(client));

        var bootstrap = await client.GetFromJsonAsync<BootstrapResponse>("/api/v1/tenancy/bootstrap", JsonOptions);
        var products = await client.GetFromJsonAsync<PagedResponse<ProductResponse>>("/api/v1/products");
        var milk = products!.Items.Single(p => p.Sku == "MILK-1L");

        var invalidLocationSale = new CompleteSaleRequest(
            Guid.NewGuid(),
            bootstrap!.TerminalId,
            null,
            Guid.NewGuid(),
            [new CompleteSaleLineRequest(milk.Id, 1, 0)],
            [new CompleteSalePaymentRequest(PaymentMethod.Cash, 68, 68, null)]);
        var invalidResponse = await client.PostAsJsonAsync("/api/v1/sales/complete", invalidLocationSale);
        Assert.Equal(HttpStatusCode.NotFound, invalidResponse.StatusCode);

        var oversell = new CompleteSaleRequest(
            bootstrap.LocationId,
            bootstrap.TerminalId,
            null,
            Guid.NewGuid(),
            [new CompleteSaleLineRequest(milk.Id, 1000, 0)],
            [new CompleteSalePaymentRequest(PaymentMethod.Cash, 68000, 68000, null)]);
        var oversellResponse = await client.PostAsJsonAsync("/api/v1/sales/complete", oversell);
        Assert.Equal(HttpStatusCode.Conflict, oversellResponse.StatusCode);

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<CommerceDbContext>();
        Assert.Equal(0, await db.Sales.CountAsync());
        Assert.False(await db.InventoryTransactions.AnyAsync(t => t.SourceDocumentType == "Sale"));
    }

    private static async Task<string> LoginAsync(HttpClient client)
    {
        var response = await client.PostAsJsonAsync("/api/v1/auth/login", new LoginRequest("admin@example.test", "ChangeMe123!"));
        response.EnsureSuccessStatusCode();
        var login = await response.Content.ReadFromJsonAsync<TestLoginResponse>(JsonOptions);
        return login!.AccessToken;
    }

    private sealed record TestLoginResponse(string AccessToken);
    private sealed record PagedResponse<T>(IReadOnlyList<T> Items, int Page, int PageSize, int TotalCount);
}

public sealed class TestAppFactory : WebApplicationFactory<Program>
{
    private readonly InMemoryDatabaseRoot _databaseRoot = new();
    private readonly string _databaseName = $"commerce-{Guid.NewGuid()}";

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");
        builder.UseSetting("PILOT_WEB_ORIGIN", "https://shop.pages.dev");
        builder.ConfigureAppConfiguration(configuration =>
        {
            configuration.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["AUTH_SIGNING_KEY"] = "testing-signing-key",
                ["PILOT_WEB_ORIGIN"] = "https://shop.pages.dev",
                ["PLATFORM_ADMIN_KEY"] = "test-platform-owner-key",
                ["PILOT_PAYMENT_UPI_ID"] = "pilot@example",
                ["PILOT_ENFORCE_TRIAL_EXPIRY"] = "true",
                ["RAZORPAY_WEBHOOK_SECRET"] = "test-webhook-secret"
            });
        });
        builder.ConfigureServices(services =>
        {
            var descriptors = services
                .Where(d =>
                    d.ServiceType == typeof(DbContextOptions) ||
                    d.ServiceType == typeof(DbContextOptions<CommerceDbContext>) ||
                    d.ServiceType.FullName?.Contains("IDbContextOptionsConfiguration", StringComparison.Ordinal) == true)
                .ToArray();
            foreach (var descriptor in descriptors)
            {
                services.Remove(descriptor);
            }

            services.AddDbContext<CommerceDbContext>(options => options
                .UseInMemoryDatabase(_databaseName, _databaseRoot)
                .ConfigureWarnings(warnings => warnings.Ignore(InMemoryEventId.TransactionIgnoredWarning)));
            using var provider = services.BuildServiceProvider();
            using var scope = provider.CreateScope();
            var seeder = scope.ServiceProvider.GetRequiredService<DevelopmentSeeder>();
            seeder.SeedAsync(CancellationToken.None).GetAwaiter().GetResult();
        });
    }
}
