using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Pos.Application.Auth;
using Pos.Application.Common;
using Pos.Application.People;
using Pos.Application.Tenancy;
using Pos.Infrastructure.Persistence;
using Xunit;

namespace Pos.Postgres.Tests;

[Collection(PostgresCollection.Name)]
public sealed class PeopleTests
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter() } };

    [Fact]
    public async Task Employee_create_replay_edit_and_filter_do_not_create_login_accounts()
    {
        await using var f = await PostgresTestAppFactory.CreateAsync(); using var client = await Login(f);
        var boot = (await client.GetFromJsonAsync<BootstrapResponse>("/api/v1/tenancy/bootstrap", Json))!;
        var request = Request(boot.LocationId);
        var created = await Post(client, request);
        Assert.Equal("EMP_01", created.Code);
        var replay = await Post(client, request); Assert.Equal(created.Id, replay.Id);
        Assert.Equal(HttpStatusCode.Conflict, (await client.PostAsJsonAsync("/api/v1/people/employees", request with { Fields = request.Fields with { JobTitle = "Different" } }, Json)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await client.PostAsJsonAsync("/api/v1/people/employees", request with { ClientGeneratedId = Guid.NewGuid() }, Json)).StatusCode);
        var update = new UpdateEmployeeRequest(created.Version, request.Fields with { DisplayName = "Revised employee", IsActive = false }, null, null, null);
        var response = await client.PutAsJsonAsync($"/api/v1/people/employees/{created.Id}", update, Json); Assert.True(response.IsSuccessStatusCode, await response.Content.ReadAsStringAsync());
        var edited = (await response.Content.ReadFromJsonAsync<EmployeeResponse>(Json))!; Assert.True(edited.Version > created.Version); Assert.False(edited.IsActive);
        Assert.Equal(HttpStatusCode.Conflict, (await client.PutAsJsonAsync($"/api/v1/people/employees/{created.Id}", update, Json)).StatusCode);
        var page = (await client.GetFromJsonAsync<PagedResponse<EmployeeResponse>>("/api/v1/people/employees?q=revised&isActive=false", Json))!;
        Assert.Equal(1, page.TotalCount); Assert.Equal(created.Id, Assert.Single(page.Items).Id);
        Assert.Empty((await client.GetFromJsonAsync<PagedResponse<EmployeeResponse>>("/api/v1/people/employees?isActive=true", Json))!.Items);
        await using var scope = f.Services.CreateAsyncScope(); var db = scope.ServiceProvider.GetRequiredService<CommerceDbContext>();
        Assert.Equal(2, await db.Users.CountAsync()); Assert.Equal(1, await db.Employees.CountAsync());
        Assert.Equal(1, await db.AuditLogs.CountAsync(a => a.Action == "EmployeeCreated")); Assert.Equal(1, await db.AuditLogs.CountAsync(a => a.Action == "EmployeeUpdated"));
        var audit = (await db.AuditLogs.SingleAsync(a => a.Action == "EmployeeUpdated")).AfterJson!;
        Assert.DoesNotContain("Revised employee", audit);
        Assert.DoesNotContain("Address", audit, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("Salary", audit, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task Cashier_denial_foreign_location_and_foreign_employee_cannot_cross_tenants()
    {
        await using var f = await PostgresTestAppFactory.CreateAsync(); using var admin = await Login(f); using var cashier = await Login(f, "cashier@example.test");
        var foreign = Guid.NewGuid(); var org = Guid.NewGuid(); var business = Guid.NewGuid(); var location = Guid.NewGuid(); var employee = Guid.NewGuid();
        await using (var scope = f.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<CommerceDbContext>();
            db.Tenants.Add(new Tenant { Id = foreign, Name = "Other", Status = Pos.Domain.Tenancy.TenantStatus.Active });
            db.Organizations.Add(new Organization { Id = org, TenantId = foreign, Name = "Other", LegalName = "Other" });
            db.Businesses.Add(new Business { Id = business, TenantId = foreign, OrganizationId = org, Name = "Other" });
            db.Locations.Add(new Location { Id = location, TenantId = foreign, OrganizationId = org, BusinessId = business, Name = "Private", Code = "PRIVATE", StateCode = "19" });
            db.Employees.Add(new Employee { Id = employee, TenantId = foreign, ClientGeneratedId = Guid.NewGuid(), Code = "PRIVATE", DisplayName = "Private employee", LocationId = location, JoinedOn = new(2020, 1, 1) }); await db.SaveChangesAsync();
        }
        var boot = (await admin.GetFromJsonAsync<BootstrapResponse>("/api/v1/tenancy/bootstrap", Json))!;
        Assert.Equal(HttpStatusCode.Forbidden, (await cashier.GetAsync("/api/v1/people/employees")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await cashier.GetAsync("/api/v1/people/locations")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await cashier.PostAsJsonAsync("/api/v1/people/employees", Request(boot.LocationId), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.PostAsJsonAsync("/api/v1/people/employees", Request(location), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.PutAsJsonAsync($"/api/v1/people/employees/{employee}", new UpdateEmployeeRequest(1, Request(boot.LocationId).Fields, null, null, null), Json)).StatusCode);
        Assert.Empty((await admin.GetFromJsonAsync<PagedResponse<EmployeeResponse>>("/api/v1/people/employees", Json))!.Items);
        Assert.DoesNotContain((await admin.GetFromJsonAsync<WorkLocationResponse[]>("/api/v1/people/locations", Json))!, l => l.Id == location);
    }

    [Fact]
    public async Task Concurrent_same_code_is_unique_and_invalid_input_leaves_no_employee_audit()
    {
        await using var f = await PostgresTestAppFactory.CreateAsync(); using var client = await Login(f);
        var boot = (await client.GetFromJsonAsync<BootstrapResponse>("/api/v1/tenancy/bootstrap", Json))!; var r = Request(boot.LocationId);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync("/api/v1/people/employees", r with { Fields = r.Fields with { Code = "bad code" } }, Json)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.GetAsync("/api/v1/people/employees?page=0")).StatusCode);
        var results = await Task.WhenAll(client.PostAsJsonAsync("/api/v1/people/employees", r, Json), client.PostAsJsonAsync("/api/v1/people/employees", r with { ClientGeneratedId = Guid.NewGuid() }, Json));
        Assert.Single(results, r => r.IsSuccessStatusCode); Assert.Single(results, r => r.StatusCode == HttpStatusCode.Conflict);
        await using var scope = f.Services.CreateAsyncScope(); var db = scope.ServiceProvider.GetRequiredService<CommerceDbContext>(); Assert.Equal(1, await db.Employees.CountAsync()); Assert.Equal(1, await db.AuditLogs.CountAsync(a => a.Action == "EmployeeCreated"));
    }

    private static CreateEmployeeRequest Request(Guid location) => new(Guid.NewGuid(), new("emp_01", "Employee One", location, "Cashier", "", 0m, new(2020, 1, 1), true), null, null, null);
    private static async Task<EmployeeResponse> Post(HttpClient client, object body)
    { var r = await client.PostAsJsonAsync("/api/v1/people/employees", body, Json); Assert.True(r.IsSuccessStatusCode, await r.Content.ReadAsStringAsync()); return (await r.Content.ReadFromJsonAsync<EmployeeResponse>(Json))!; }
    private static async Task<HttpClient> Login(PostgresTestAppFactory f, string email = "admin@example.test")
    { var c = f.CreateClient(); var r = await c.PostAsJsonAsync("/api/v1/auth/login", new LoginRequest(email, "ChangeMe123!"), Json); r.EnsureSuccessStatusCode(); c.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", (await r.Content.ReadFromJsonAsync<LoginResponse>(Json))!.AccessToken); return c; }
}
