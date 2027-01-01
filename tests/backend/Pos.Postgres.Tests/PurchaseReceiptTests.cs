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
using Pos.Application.Tenancy;
using Pos.Infrastructure.Persistence;
using Xunit;

namespace Pos.Postgres.Tests;

[Collection(PostgresCollection.Name)]
public sealed class PurchaseReceiptTests
{
    [Fact]
    public async Task Concurrent_retries_record_one_receipt_and_one_stock_movement()
    {
        await using var f = await PostgresTestAppFactory.CreateAsync();
        using var client = f.CreateClient();
        var login = await client.PostAsJsonAsync("/api/v1/auth/login", new LoginRequest("admin@example.test", "ChangeMe123!"));
        login.EnsureSuccessStatusCode();
        var json = new JsonSerializerOptions(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter() } };
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", (await login.Content.ReadFromJsonAsync<LoginResponse>(json))!.AccessToken);
        var boot = (await client.GetFromJsonAsync<BootstrapResponse>("/api/v1/tenancy/bootstrap", json))!;
        var milk = (await client.GetFromJsonAsync<PagedResponse<ProductResponse>>("/api/v1/products"))!.Items.Single(p => p.Sku == "MILK-1L");
        var supplierResponse = await client.PostAsJsonAsync("/api/v1/suppliers", new { name = "Supplier", companyName = "Supplier", phone = (string?)null, address = "", openingBalance = 0, openingBalanceDirection = "Credit" });
        Assert.Equal(HttpStatusCode.Created, supplierResponse.StatusCode);
        var supplierJson = await supplierResponse.Content.ReadFromJsonAsync<JsonElement>();
        var supplierId = supplierJson.GetProperty("id").GetGuid();
        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        var request = new PurchaseReceiptRequest(Guid.NewGuid(), boot.LocationId, boot.WarehouseId, "Supplier", "INV-01", today, [new(milk.Id, 5, 40)]);
        var responses = await Task.WhenAll(client.PostAsJsonAsync("/api/v1/purchases", request), client.PostAsJsonAsync("/api/v1/purchases", request));
        foreach (var response in responses) Assert.True(response.StatusCode == HttpStatusCode.OK, await response.Content.ReadAsStringAsync());
        var receipts = await Task.WhenAll(responses.Select(async r => (await r.Content.ReadFromJsonAsync<PurchaseReceiptResponse>())!));
        Assert.Equal(receipts[0].Id, receipts[1].Id);
        Assert.Single(receipts, r => r.IdempotentReplay);
        await using var scope = f.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<CommerceDbContext>();
        Assert.Equal(1, await db.PurchaseReceipts.CountAsync());
        Assert.Equal(1, await db.InventoryTransactions.CountAsync(x => x.SourceDocumentType == "PurchaseReceipt" && x.SourceDocumentId == receipts[0].Id));
        var duplicateInvoice = request with { ClientGeneratedId = Guid.NewGuid(), SupplierName = " supplier ", InvoiceNumber = " inv-01 " };
        var duplicateResponse = await client.PostAsJsonAsync("/api/v1/purchases", duplicateInvoice);
        Assert.Equal(HttpStatusCode.Conflict, duplicateResponse.StatusCode);
        Assert.Contains("already been recorded", await duplicateResponse.Content.ReadAsStringAsync(), StringComparison.OrdinalIgnoreCase);
        Assert.Equal(1, await db.PurchaseReceipts.CountAsync());
        var returnRequest = new PurchaseReturnRequest(Guid.NewGuid(), receipts[0].Id, "Damaged items", [new(milk.Id, 2)], 80, 0, 0, 0);
        var returnResponse = await client.PostAsJsonAsync("/api/v1/purchases/returns", returnRequest);
        Assert.Equal(HttpStatusCode.OK, returnResponse.StatusCode);
        var returned = (await returnResponse.Content.ReadFromJsonAsync<PurchaseReturnResponse>())!;
        Assert.False(returned.IdempotentReplay);
        Assert.Equal(80m, returned.Total);
        var returnRetry = await client.PostAsJsonAsync("/api/v1/purchases/returns", returnRequest);
        Assert.Equal(HttpStatusCode.OK, returnRetry.StatusCode);
        Assert.True((await returnRetry.Content.ReadFromJsonAsync<PurchaseReturnResponse>())!.IdempotentReplay);
        Assert.Equal(1, await db.SupplierPayments.CountAsync(x => x.Method == "CreditNote" && x.PurchaseReceiptId == receipts[0].Id));
        Assert.Equal(-2m, await db.InventoryTransactions.Where(x => x.SourceDocumentId == receipts[0].Id && x.SourceDocumentType!.StartsWith("PurchaseReturn:")).SumAsync(x => x.QuantityDelta));
        var excessiveReturn = returnRequest with { ClientGeneratedId = Guid.NewGuid(), Lines = [new(milk.Id, 4)] };
        var excessiveReturnResponse = await client.PostAsJsonAsync("/api/v1/purchases/returns", excessiveReturn);
        Assert.Equal(HttpStatusCode.Conflict, excessiveReturnResponse.StatusCode);
        var from = today.AddDays(-1).ToString("yyyy-MM-dd");
        var to = today.AddDays(1).ToString("yyyy-MM-dd");
        var statementUrl = $"/api/v1/supplier-statement?supplierName=Supplier&from={from}&to={to}";
        var statement = await client.GetFromJsonAsync<JsonElement>(statementUrl);
        Assert.Equal(supplierId, statement.GetProperty("supplierId").GetGuid());
        Assert.Equal(120m, statement.GetProperty("closingBalance").GetDecimal());
        var statementEntries = statement.GetProperty("entries").EnumerateArray().ToArray();
        Assert.Contains(statementEntries, x => x.GetProperty("type").GetString() == "Purchase");
        Assert.Contains(statementEntries, x => x.GetProperty("type").GetString() == "Purchase return");
        var returnReport = await client.GetFromJsonAsync<JsonElement[]>($"/api/v1/reports/purchase-returns?from={from}&to={to}");
        Assert.Single(returnReport!);
        Assert.Equal(80m, returnReport![0].GetProperty("total").GetDecimal());
        Assert.Equal(milk.Name, returnReport[0].GetProperty("lines")[0].GetProperty("productName").GetString());
        var valid = request with { ClientGeneratedId = Guid.NewGuid(), InvoiceNumber = "INV-02" };
        var invalid = request with { ClientGeneratedId = Guid.NewGuid(), Lines = [new(milk.Id, 0, 40)] };
        var batch = await client.PostAsJsonAsync("/api/v1/purchases/bulk", new[] { valid, invalid });
        Assert.True(batch.IsSuccessStatusCode, await batch.Content.ReadAsStringAsync());
        var results = (await batch.Content.ReadFromJsonAsync<Pos.Api.PurchaseBatchItemResult[]>())!;
        Assert.Equal("created", results[0].Status); Assert.Equal("invalid", results[1].Status);
        var retry = await client.PostAsJsonAsync("/api/v1/purchases/bulk", new[] { valid, invalid });
        results = (await retry.Content.ReadFromJsonAsync<Pos.Api.PurchaseBatchItemResult[]>())!;
        Assert.Equal("replayed", results[0].Status); Assert.Equal("invalid", results[1].Status);
    }
}
