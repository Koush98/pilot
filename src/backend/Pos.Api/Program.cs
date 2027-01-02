using System.Text.Json.Serialization;
using System.Security.Claims;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.HttpOverrides;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Pos.Api.Security;
using Pos.Api;
using Pos.Application.Auth;
using Pos.Application.Administration;
using Pos.Application.Catalog;
using Pos.Application.Common;
using Pos.Application.Customers;
using Pos.Application.Inventory;
using Pos.Application.Liquor;
using Pos.Application.People;
using Pos.Application.Reporting;
using Pos.Application.Retail;
using Pos.Application.Sales;
using Pos.Application.Tenancy;
using Pos.Application.Sync;
using Pos.Sync.Contracts;
using Pos.Domain.Catalog;
using Pos.Domain.Identity;
using Pos.Domain.Sales;
using Pos.Domain.Security;
using Pos.Infrastructure.Persistence;

var builder = WebApplication.CreateBuilder(args);

var loginPermitLimit = builder.Configuration.GetValue<int?>("AUTH_LOGIN_RATE_LIMIT") ?? 10;
if (loginPermitLimit is < 1 or > 100)
    throw new InvalidOperationException("AUTH_LOGIN_RATE_LIMIT must be between 1 and 100.");

builder.Logging.ClearProviders();
builder.Logging.AddJsonConsole(options => options.IncludeScopes = true);
builder.Services.AddProblemDetails();
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddPolicy("login", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = loginPermitLimit, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    options.AddPolicy("registration", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 3, Window = TimeSpan.FromMinutes(10), QueueLimit = 0 }));
    options.AddPolicy("password-recovery", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 3, Window = TimeSpan.FromMinutes(15), QueueLimit = 0 }));
    options.AddPolicy("platform-admin", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 12, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
});
builder.Services.AddOpenApi("v1");
var webOrigin = builder.Configuration["PILOT_WEB_ORIGIN"];
builder.Services.AddCors(options =>
{
    options.AddPolicy("DevelopmentWeb", policy =>
        policy.WithOrigins("http://localhost:3000", "http://127.0.0.1:3000")
            .AllowAnyHeader()
            .AllowAnyMethod());
    options.AddPolicy("HostedWeb", policy =>
    {
        if (!string.IsNullOrEmpty(webOrigin)) policy.WithOrigins(webOrigin).AllowAnyHeader().AllowAnyMethod();
    });
});
builder.Services.ConfigureHttpJsonOptions(options =>
{
    options.SerializerOptions.Converters.Add(new JsonStringEnumConverter());
});

var connectionString = Environment.GetEnvironmentVariable("POSTGRES_CONNECTION_STRING")
    ?? builder.Configuration.GetConnectionString("Postgres")
    ?? (builder.Environment.IsEnvironment("Testing") ? "Host=localhost;Database=testing" : null)
    ?? throw new InvalidOperationException("PostgreSQL connection string is required.");
connectionString = PostgresConnectionString.Normalize(connectionString);

builder.Services.AddDbContext<CommerceDbContext>(options => options.UseNpgsql(connectionString));
builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<IPasswordHasher, Pbkdf2PasswordHasher>();
builder.Services.AddScoped<AuthService>();
builder.Services.AddScoped<PasswordRecoveryService>();
builder.Services.AddScoped<AdministrationService>();
builder.Services.AddScoped<PlatformAdministrationService>();
builder.Services.AddHttpClient<SubscriptionPaymentService>();
builder.Services.AddScoped<AuditService>();
builder.Services.AddScoped<ProductService>();
builder.Services.AddScoped<CategoryService>();
builder.Services.AddScoped<CustomerService>();
builder.Services.AddScoped<SupplierService>();
builder.Services.AddScoped<InventoryService>();
builder.Services.AddScoped<PurchaseReceiptService>();
builder.Services.AddScoped<AccountAndTaxService>();
builder.Services.AddScoped<LiquorService>();
builder.Services.AddScoped<EmployeeService>();
builder.Services.AddScoped<StoreService>();
builder.Services.AddScoped<AttendanceService>();
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddScoped<PayrollService>();
builder.Services.AddScoped<WorkerReportService>();
builder.Services.AddScoped<CompleteSaleService>();
builder.Services.AddScoped<ReportingService>();
builder.Services.AddScoped<CashDrawerService>();
builder.Services.AddScoped<SaleCorrectionService>();
builder.Services.AddScoped<TenancyService>();
builder.Services.AddScoped<SyncService>();
builder.Services.AddScoped<OutboxPublisher>();
if (!builder.Environment.IsEnvironment("Testing")) builder.Services.AddHostedService<Pos.Api.OutboxWorker>();
if (!builder.Environment.IsEnvironment("Testing")) builder.Services.AddHostedService<Pos.Api.PayrollGenerationWorker>();
if (!builder.Environment.IsEnvironment("Testing")) builder.Services.AddHostedService<Pos.Api.PortalReminderWorker>();
builder.Services.AddScoped<DevelopmentSeeder>();
builder.Services.AddScoped<ICurrentUserAccessor, HttpCurrentUserAccessor>();
builder.Services.AddScoped<ITenantContext, TenantContext>();
builder.Services.AddSingleton<ITokenIssuer, HmacTokenIssuer>();
builder.Services.AddSingleton(new SaleCalculator(new IndiaGstTaxCalculator()));

builder.Services.AddAuthentication(SignedBearerAuthenticationHandler.SchemeName)
    .AddScheme<SignedBearerAuthenticationOptions, SignedBearerAuthenticationHandler>(SignedBearerAuthenticationHandler.SchemeName, _ => { });
builder.Services.AddAuthorization(options =>
{
    options.AddPolicy("ReadSales", policy => policy.RequireAuthenticatedUser().RequireAssertion(context =>
        context.User.HasClaim("permission", nameof(Permission.CompleteSale)) || context.User.HasClaim("permission", nameof(Permission.ViewReports)) || context.User.HasClaim("permission", nameof(Permission.ProcessReturns)) || context.User.HasClaim("permission", nameof(Permission.VoidSales))));
    options.AddPolicy("ReadRetailCorrections", policy => policy.RequireAuthenticatedUser().RequireAssertion(context =>
        context.User.HasClaim("permission", nameof(Permission.CompleteSale)) || context.User.HasClaim("permission", nameof(Permission.ProcessReturns)) || context.User.HasClaim("permission", nameof(Permission.VoidSales))));
    foreach (var permission in Enum.GetValues<Permission>())
    {
        options.AddPolicy(permission.ToString(), policy =>
        {
            policy.RequireAuthenticatedUser();
            policy.RequireClaim("permission", permission.ToString());
        });
    }
});

var app = builder.Build();
var demoMode = app.Configuration.GetValue<bool>("PILOT_DEMO_MODE");
var autoMigrate = app.Environment.IsDevelopment() || app.Configuration.GetValue<bool>("PILOT_AUTO_MIGRATE");
var publicRegistrationEnabled = app.Environment.IsDevelopment() || app.Configuration.GetValue<bool>("PILOT_ALLOW_PUBLIC_REGISTRATION");
if (!string.IsNullOrEmpty(webOrigin) && (!Uri.TryCreate(webOrigin, UriKind.Absolute, out var parsedOrigin)
    || parsedOrigin.Scheme != Uri.UriSchemeHttps || parsedOrigin.UserInfo.Length != 0
    || parsedOrigin.AbsolutePath != "/" || parsedOrigin.Query.Length != 0 || parsedOrigin.Fragment.Length != 0
    || webOrigin.EndsWith('/')))
    throw new InvalidOperationException("PILOT_WEB_ORIGIN must be an HTTPS origin without a trailing slash.");

var demoAdminPassword = app.Configuration["DEMO_ADMIN_PASSWORD"];
if (demoMode && (string.IsNullOrWhiteSpace(demoAdminPassword) || demoAdminPassword.Length < 12))
    throw new InvalidOperationException("PILOT_DEMO_MODE requires a DEMO_ADMIN_PASSWORD of at least 12 characters.");

if (!app.Environment.IsEnvironment("Testing"))
{
    var signingKey = builder.Configuration["Auth:SigningKey"] ?? builder.Configuration["AUTH_SIGNING_KEY"];
    if (string.IsNullOrWhiteSpace(signingKey) || System.Text.Encoding.UTF8.GetByteCount(signingKey) < 32)
        throw new InvalidOperationException("Configure an authentication signing key of at least 32 bytes.");
}

app.Use(async (context, next) =>
{
    var correlationId = Guid.NewGuid().ToString("N");
    context.TraceIdentifier = correlationId;
    context.Response.Headers["X-Correlation-ID"] = correlationId;
    using var scope = app.Logger.BeginScope(new Dictionary<string, object> { ["CorrelationId"] = correlationId });
    await next(context);
});

app.UseExceptionHandler(errorApp =>
{
    errorApp.Run(async context =>
    {
        var feature = context.Features.Get<IExceptionHandlerFeature>();
        var error = feature?.Error;
        var (status, title, detail, errors) = error switch
        {
            AppValidationException validation => (StatusCodes.Status400BadRequest, "Validation failed", "One or more validation errors occurred.", validation.Errors),
            NotFoundException notFound => (StatusCodes.Status404NotFound, "Not found", notFound.Message, null),
            ForbiddenException forbidden => (StatusCodes.Status403Forbidden, "Forbidden", forbidden.Message, null),
            ConflictException conflict => (StatusCodes.Status409Conflict, "Conflict", conflict.Message, null),
            DbUpdateConcurrencyException => (StatusCodes.Status409Conflict, "Conflict", "Record changed. Refresh before retrying.", null),
            DbUpdateException { InnerException: Npgsql.PostgresException { SqlState: "23505" } } => (StatusCodes.Status409Conflict, "Conflict", "A record with the same identifier already exists.", null),
            DbUpdateException { InnerException: Npgsql.PostgresException { SqlState: "23503" or "22001" or "22003" } } => (StatusCodes.Status400BadRequest, "Invalid data", "A field or related record is invalid.", null),
            UnauthorizedAccessException => (StatusCodes.Status401Unauthorized, "Unauthorized", "Authentication is required.", null),
            _ => (StatusCodes.Status500InternalServerError, "Unexpected error", "The request could not be completed.", null)
        };

        context.Response.StatusCode = status;
        if (errors is not null)
        {
            await context.Response.WriteAsJsonAsync(new HttpValidationProblemDetails(errors) { Status = status, Title = title, Detail = detail });
            return;
        }

        await context.Response.WriteAsJsonAsync(new ProblemDetails { Status = status, Title = title, Detail = detail });
    });
});

// Only the local reverse proxy is trusted to supply the client address.
if (builder.Configuration.GetValue<bool>("TrustLoopbackProxy"))
{
    var forwarded = new ForwardedHeadersOptions { ForwardedHeaders = ForwardedHeaders.XForwardedFor, ForwardLimit = 1 };
    forwarded.KnownProxies.Clear();
    forwarded.KnownIPNetworks.Clear();
    forwarded.KnownProxies.Add(IPAddress.Loopback);
    forwarded.KnownProxies.Add(IPAddress.IPv6Loopback);
    app.UseForwardedHeaders(forwarded);
}

if (autoMigrate || demoMode)
{
    await using var scope = app.Services.CreateAsyncScope();
    var db = scope.ServiceProvider.GetRequiredService<CommerceDbContext>();
    if (autoMigrate) await db.Database.MigrateAsync();
    if (demoMode) await scope.ServiceProvider.GetRequiredService<DevelopmentSeeder>().SeedAsync(CancellationToken.None);
}

if (app.Environment.IsDevelopment())
{
    app.UseCors("DevelopmentWeb");
}
else if (!string.IsNullOrEmpty(webOrigin))
{
    app.UseCors("HostedWeb");
}

app.UseAuthentication();
app.Use(async (context, next) =>
{
    if (context.User.HasClaim("billing_only", "true"))
    {
        var path = context.Request.Path;
        var allowed = path.StartsWithSegments("/api/v1/subscription")
            || path.Equals("/api/v1/auth/me", StringComparison.OrdinalIgnoreCase);
        if (!allowed)
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            await context.Response.WriteAsJsonAsync(new ProblemDetails { Status = 403, Title = "Subscription required", Detail = "Renew your Pilot subscription to continue using shop operations." });
            return;
        }
    }
    await next(context);
});
app.Use(async (context, next) =>
{
    using var scope = app.Logger.BeginScope(new Dictionary<string, object?>
    {
        ["TenantId"] = context.User.FindFirstValue("tenant_id"),
        ["UserId"] = context.User.FindFirstValue(ClaimTypes.NameIdentifier)
    });
    await next(context);
});
app.UseRateLimiter();
app.UseAuthorization();
app.MapOpenApi("/openapi/{documentName}.json");

app.MapGet("/health", () => Results.Ok(new { status = "healthy" }));
app.MapGet("/health/ready", async (CommerceDbContext db, CancellationToken cancellationToken) =>
{
    var canConnect = await db.Database.CanConnectAsync(cancellationToken);
    return canConnect ? Results.Ok(new { status = "ready", database = "postgres" }) : Results.Problem("PostgreSQL is unavailable.", statusCode: StatusCodes.Status503ServiceUnavailable);
});

var api = app.MapGroup("/api/v1");

var platformAdmin = api.MapGroup("/platform-admin").RequireRateLimiting("platform-admin");
platformAdmin.AddEndpointFilter(async (context, next) =>
{
    var config = context.HttpContext.RequestServices.GetRequiredService<IConfiguration>();
    var expected = config["PLATFORM_ADMIN_KEY"];
    if (string.IsNullOrWhiteSpace(expected))
        return Results.Problem("Platform owner administration is not configured on this API.", statusCode: StatusCodes.Status503ServiceUnavailable);
    var supplied = context.HttpContext.Request.Headers["X-Platform-Admin-Key"].ToString();
    var valid = CryptographicOperations.FixedTimeEquals(
        SHA256.HashData(Encoding.UTF8.GetBytes(expected)),
        SHA256.HashData(Encoding.UTF8.GetBytes(supplied)));
    return valid ? await next(context) : Results.Unauthorized();
});
platformAdmin.MapGet("/overview", async (PlatformAdministrationService service, CancellationToken ct) => Results.Ok(await service.OverviewAsync(ct)));
platformAdmin.MapGet("/tenants", async (PlatformAdministrationService service, string? q, int? page, int? pageSize, CancellationToken ct) =>
    Results.Ok(await service.TenantsAsync(q, page ?? 1, pageSize ?? 30, ct)));
platformAdmin.MapPut("/tenants/{tenantId:guid}/subscription", async (PlatformAdministrationService service, Guid tenantId, SavePortalSubscriptionRequest request, CancellationToken ct) =>
    Results.Ok(await service.SaveSubscriptionAsync(tenantId, request, ct)));
platformAdmin.MapGet("/plan-settings", async (PlatformAdministrationService service, CancellationToken ct) => Results.Ok(await service.PlanSettingsAsync(ct)));
platformAdmin.MapPut("/plan-settings", async (PlatformAdministrationService service, SavePortalPlanSettingsRequest request, CancellationToken ct) => Results.Ok(await service.SavePlanSettingsAsync(request, ct)));
platformAdmin.MapGet("/email", async (PlatformAdministrationService service, CancellationToken ct) => Results.Ok(await service.MailSettingsAsync(ct)));
platformAdmin.MapPut("/email", async (PlatformAdministrationService service, SavePortalMailSettingsRequest request, CancellationToken ct) =>
    Results.Ok(await service.SaveMailSettingsAsync(request, ct)));
platformAdmin.MapPost("/email/test", async (PlatformAdministrationService service, SendTestPortalEmailRequest request, CancellationToken ct) =>
{
    await service.TestEmailAsync(request.To, ct);
    return Results.Ok(new { message = "Test email sent." });
});
platformAdmin.MapPost("/reminders/send", async (PlatformAdministrationService service, CancellationToken ct) =>
    Results.Ok(await service.SendDueRemindersAsync(true, ct)));
platformAdmin.MapGet("/payments", async (SubscriptionPaymentService service, string? status, CancellationToken ct) => Results.Ok(await service.AdminPaymentsAsync(status, ct)));
platformAdmin.MapPost("/payments/{paymentId:guid}/review", async (SubscriptionPaymentService service, Guid paymentId, ReviewPortalPaymentRequest request, CancellationToken ct) => Results.Ok(await service.ReviewManualAsync(paymentId, request, ct)));

api.MapPost("/auth/login", async (AuthService auth, LoginRequest request, CancellationToken cancellationToken) =>
    Results.Ok(await auth.LoginAsync(request, cancellationToken))).AllowAnonymous().RequireRateLimiting("login");
api.MapPost("/auth/password/forgot", async (PasswordRecoveryService recovery, ForgotPasswordRequest request, CancellationToken ct) =>
    Results.Ok(await recovery.RequestAsync(request.Email, ct))).AllowAnonymous().RequireRateLimiting("password-recovery");
api.MapPost("/auth/password/reset", async (PasswordRecoveryService recovery, ResetPasswordByEmailRequest request, CancellationToken ct) =>
    Results.Ok(await recovery.ResetAsync(request.Token, request.Password, ct))).AllowAnonymous().RequireRateLimiting("password-recovery");
api.MapGet("/auth/registration-status", () => Results.Ok(new { enabled = publicRegistrationEnabled })).AllowAnonymous();
if (publicRegistrationEnabled)
{
    api.MapPost("/auth/register", async (AuthService auth, RegisterRequest request, CancellationToken cancellationToken) =>
        Results.Ok(await auth.RegisterAsync(request, cancellationToken))).AllowAnonymous().RequireRateLimiting("registration");
}

var protectedApi = api.MapGroup("").RequireAuthorization();
api.MapPost("/subscription/razorpay/webhook", async (HttpRequest request, SubscriptionPaymentService service, CancellationToken ct) =>
{
    const int maximumWebhookBytes = 256 * 1024;
    if (request.ContentLength > maximumWebhookBytes) return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
    await using var buffer = new MemoryStream();
    var chunk = new byte[8192];
    int read;
    while ((read = await request.Body.ReadAsync(chunk, ct)) > 0)
    {
        if (buffer.Length + read > maximumWebhookBytes) return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
        await buffer.WriteAsync(chunk.AsMemory(0, read), ct);
    }
    await service.ProcessRazorpayWebhookAsync(buffer.ToArray(), request.Headers["X-Razorpay-Signature"].ToString(), ct);
    return Results.Ok(new { received = true });
}).AllowAnonymous();
protectedApi.MapGet("/subscription", async (SubscriptionPaymentService service, ClaimsPrincipal principal, CancellationToken ct) =>
    Results.Ok(await service.CurrentAsync(principal.HasClaim("billing_only", "true"), ct))).RequireAuthorization(nameof(Permission.ManageSettings));
protectedApi.MapPost("/subscription/razorpay/order", async (SubscriptionPaymentService service, CancellationToken ct) => Results.Ok(await service.CreateOrderAsync(ct))).RequireAuthorization(nameof(Permission.ManageSettings));
protectedApi.MapPost("/subscription/razorpay/verify", async (SubscriptionPaymentService service, VerifyPortalPaymentRequest request, CancellationToken ct) => Results.Ok(await service.VerifyOrderAsync(request, ct))).RequireAuthorization(nameof(Permission.ManageSettings));
protectedApi.MapPost("/subscription/manual-payment", async (SubscriptionPaymentService service, SubmitManualPortalPaymentRequest request, CancellationToken ct) => Results.Ok(await service.SubmitManualAsync(request, ct))).RequireAuthorization(nameof(Permission.ManageSettings));
protectedApi.MapGet("/auth/me", async (CommerceDbContext db, ICurrentUserAccessor accessor, ClaimsPrincipal principal, CancellationToken ct) =>
{
    var current = accessor.Current;
    var user = await db.Users.AsNoTracking().SingleAsync(u => u.TenantId == current.TenantId && u.Id == current.UserId, ct);
    return Results.Ok(new { current.TenantId, current.UserId, user.DisplayName, user.Email, Permissions = current.Permissions.Order().ToArray(), BillingOnly = principal.HasClaim("billing_only", "true") });
});
var administration = protectedApi.MapGroup("/administration").RequireAuthorization(nameof(Permission.ManageUsers));
administration.MapGet("/permissions", () => Results.Ok(Enum.GetNames<Permission>()));
administration.MapGet("/roles", async (AdministrationService service, CancellationToken ct) => Results.Ok(await service.RolesAsync(ct)));
administration.MapPost("/roles", async (AdministrationService service, SaveRoleRequest request, CancellationToken ct) => Results.Ok(await service.SaveRoleAsync(null, request, ct)));
administration.MapPut("/roles/{id:guid}", async (AdministrationService service, Guid id, SaveRoleRequest request, CancellationToken ct) => Results.Ok(await service.SaveRoleAsync(id, request, ct)));
administration.MapGet("/users", async (AdministrationService service, string? q, int? page, int? pageSize, CancellationToken ct) => Results.Ok(await service.UsersAsync(q, page ?? 1, pageSize ?? 20, ct)));
administration.MapPost("/users", async (AdministrationService service, CreateUserRequest request, CancellationToken ct) => Results.Ok(await service.CreateUserAsync(request, ct)));
administration.MapPut("/users/{id:guid}", async (AdministrationService service, Guid id, UpdateUserRequest request, CancellationToken ct) => Results.Ok(await service.UpdateUserAsync(id, request, ct)));
administration.MapPost("/users/{id:guid}/password", async (AdministrationService service, Guid id, ResetPasswordRequest request, CancellationToken ct) => Results.Ok(await service.ResetPasswordAsync(id, request, ct)));
protectedApi.MapGet("/audit", [Authorize(Policy = nameof(Permission.ViewAudit))] async (AuditService service, string? action, string? entity, Guid? actorId, DateTimeOffset? fromUtc, DateTimeOffset? toUtc, int? page, int? pageSize, CancellationToken ct) =>
    Results.Ok(await service.ListAsync(action, entity, actorId, fromUtc, toUtc, page ?? 1, pageSize ?? 20, ct)));
protectedApi.MapPost("/sync/devices", [Authorize(Policy = nameof(Permission.ManageSettings))] async (SyncService service, RegisterDeviceRequest request, CancellationToken ct) =>
    Results.Ok(await service.RegisterAsync(request, ct)));
var sync = protectedApi.MapGroup("/sync/devices/{deviceId:guid}").RequireAuthorization(nameof(Permission.CompleteSale));
sync.MapGet("/snapshot", async (SyncService service, Guid deviceId, CancellationToken ct) => Results.Ok(await service.SnapshotAsync(deviceId, ct)));
sync.MapGet("/changes", async (SyncService service, Guid deviceId, long? after, int? limit, CancellationToken ct) => Results.Ok(await service.ChangesAsync(deviceId, after ?? 0, limit ?? 100, ct)));
sync.MapPost("/ack", async (SyncService service, Guid deviceId, AcknowledgeRequest request, CancellationToken ct) => Results.Ok(await service.AcknowledgeAsync(deviceId, request, ct)));
sync.MapPost("/sales", async (SyncService service, Guid deviceId, CompleteSaleRequest request, CancellationToken ct) => Results.Ok(await service.UploadAsync(deviceId, request, ct)));
protectedApi.MapGet("/tenancy/bootstrap", async (TenancyService service, CancellationToken cancellationToken) => Results.Ok(await service.BootstrapAsync(cancellationToken)));
protectedApi.MapGet("/tenancy/terminals", async (TenancyService service, CancellationToken cancellationToken) => Results.Ok(await service.TerminalsAsync(cancellationToken)));
protectedApi.MapGet("/tenancy/business-profile", [Authorize(Policy = nameof(Permission.ManageSettings))] async (TenancyService service, CancellationToken ct) => Results.Ok(await service.BusinessProfileAsync(ct)));
protectedApi.MapPut("/tenancy/business-profile", [Authorize(Policy = nameof(Permission.ManageSettings))] async (TenancyService service, UpdateBusinessProfileRequest request, CancellationToken ct) => Results.Ok(await service.UpdateBusinessProfileAsync(request, ct)));

protectedApi.MapGet("/categories", async (CommerceDbContext db, ITenantContext tenant, CancellationToken cancellationToken) =>
    Results.Ok(await db.Categories.AsNoTracking().Where(c => c.TenantId == tenant.TenantId).OrderBy(c => c.Name).Select(c => new { c.Id, c.Name, c.ParentCategoryId }).ToArrayAsync(cancellationToken)));
protectedApi.MapPost("/categories", [Authorize(Policy = nameof(Permission.ManageCatalog))] async (CategoryService service, CreateCategoryRequest request, CancellationToken cancellationToken) =>
    Results.Created("/api/v1/categories", await service.CreateAsync(request, cancellationToken)));

protectedApi.MapGet("/tax-categories", async (CommerceDbContext db, ITenantContext tenant, CancellationToken cancellationToken) =>
    Results.Ok(await db.TaxCategories.AsNoTracking().Where(t => t.TenantId == tenant.TenantId).OrderBy(t => t.Name).Select(t => new { t.Id, t.Name, t.CountryCode, t.Rate, t.TaxBehavior }).ToArrayAsync(cancellationToken)));

protectedApi.MapGet("/products", async (ProductService service, string? q, string? barcode, string? sku, int? page, int? pageSize, bool? includeInactive, Guid? locationId, CancellationToken cancellationToken) =>
    Results.Ok(await service.ListAsync(q, barcode, sku, null, null, null, null, page ?? 1, pageSize ?? 50, includeInactive ?? false, cancellationToken, locationId)));
protectedApi.MapGet("/products/search", async (ProductService service, string? q, string? barcode, string? sku, Guid? categoryId, string? brand, string? unit, Guid? taxCategoryId, int? page, int? pageSize, Guid? locationId, CancellationToken cancellationToken) =>
    Results.Ok(await service.ListAsync(q, barcode, sku, categoryId, brand, unit, taxCategoryId, page ?? 1, pageSize ?? 50, false, cancellationToken, locationId)));
protectedApi.MapGet("/products/filters", async (ProductService service, CancellationToken cancellationToken) =>
    Results.Ok(await service.FilterOptionsAsync(cancellationToken)));
protectedApi.MapPost("/products", [Authorize(Policy = nameof(Permission.ManageCatalog))] async (ProductService service, CreateProductRequest request, CancellationToken cancellationToken) =>
    Results.Created("/api/v1/products", await service.CreateAsync(request, cancellationToken)));
protectedApi.MapPost("/products/bulk", [Authorize(Policy = nameof(Permission.ManageCatalog))] async (ProductService service, CreateProductRequest[] requests, CancellationToken cancellationToken) =>
    Results.Ok(await service.CreateBulkAsync(requests, cancellationToken)));
protectedApi.MapPut("/products/{id:guid}", [Authorize(Policy = nameof(Permission.ManageCatalog))] async (ProductService service, Guid id, UpdateProductRequest request, CancellationToken cancellationToken) =>
    Results.Ok(await service.UpdateAsync(id, request, cancellationToken)));
protectedApi.MapPost("/products/{id:guid}/activate", [Authorize(Policy = nameof(Permission.ManageCatalog))] async (ProductService service, Guid id, CancellationToken cancellationToken) =>
    Results.Ok(await service.SetActiveAsync(id, true, cancellationToken)));
protectedApi.MapPost("/products/{id:guid}/deactivate", [Authorize(Policy = nameof(Permission.ManageCatalog))] async (ProductService service, Guid id, CancellationToken cancellationToken) =>
    Results.Ok(await service.SetActiveAsync(id, false, cancellationToken)));

protectedApi.MapGet("/customers", [Authorize(Policy = "ReadSales")] async (CustomerService service, string? q, CancellationToken cancellationToken) => Results.Ok(await service.ListAsync(q, cancellationToken)));
protectedApi.MapGet("/customers/options", [Authorize(Policy = "ReadSales")] async (CustomerService service, CancellationToken cancellationToken) => Results.Ok(await service.OptionsAsync(cancellationToken)));
protectedApi.MapPost("/customers", [Authorize(Policy = nameof(Permission.CompleteSale))] async (CustomerService service, CreateCustomerRequest request, CancellationToken cancellationToken) =>
    Results.Created("/api/v1/customers", await service.CreateAsync(request, cancellationToken)));
protectedApi.MapPut("/customers/{id:guid}", [Authorize(Policy = nameof(Permission.CompleteSale))] async (CustomerService service, Guid id, UpdateCustomerRequest request, CancellationToken cancellationToken) =>
    Results.Ok(await service.UpdateAsync(id, request, cancellationToken)));
protectedApi.MapPost("/customers/{id:guid}/deactivate", [Authorize(Policy = nameof(Permission.CompleteSale))] async (CustomerService service, Guid id, CancellationToken cancellationToken) =>
{ await service.DeactivateAsync(id, cancellationToken); return Results.Ok(new { deactivated = true }); });
protectedApi.MapGet("/suppliers", [Authorize(Policy = nameof(Permission.ManageInventory))] async (SupplierService service, CancellationToken ct) => Results.Ok(await service.ListAsync(ct)));
protectedApi.MapGet("/supplier-statement", [Authorize(Policy = nameof(Permission.ManageInventory))] async (SupplierService service, string supplierName, DateOnly from, DateOnly to, CancellationToken ct) => Results.Ok(await service.StatementAsync(supplierName, from, to, ct)));
protectedApi.MapGet("/reports/purchase-returns", [Authorize(Policy = nameof(Permission.ViewReports))] async (SupplierService service, DateOnly from, DateOnly to, CancellationToken ct) => Results.Ok(await service.PurchaseReturnsAsync(from, to, ct)));
protectedApi.MapPost("/suppliers", [Authorize(Policy = nameof(Permission.ManageInventory))] async (SupplierService service, CreateSupplierRequest request, CancellationToken ct) => Results.Created("/api/v1/suppliers", await service.CreateAsync(request, ct)));
protectedApi.MapPut("/suppliers/{id:guid}", [Authorize(Policy = nameof(Permission.ManageInventory))] async (SupplierService service, Guid id, UpdateSupplierRequest request, CancellationToken ct) => Results.Ok(await service.UpdateAsync(id, request, ct)));
protectedApi.MapPost("/suppliers/{id:guid}/deactivate", [Authorize(Policy = nameof(Permission.ManageInventory))] async (SupplierService service, Guid id, CancellationToken ct) => { await service.DeactivateAsync(id, ct); return Results.Ok(new { deactivated = true }); });
protectedApi.MapGet("/accounts/customers", [Authorize(Policy = nameof(Permission.ViewReports))] async (AccountAndTaxService service, CancellationToken ct) => Results.Ok(await service.CustomerBalancesAsync(ct)));
protectedApi.MapGet("/accounts/customers/{id:guid}", [Authorize(Policy = nameof(Permission.ViewReports))] async (AccountAndTaxService service, Guid id, CancellationToken ct) => Results.Ok(await service.CustomerEntriesAsync(id, ct)));
protectedApi.MapGet("/accounts/customers/{id:guid}/statement", [Authorize(Policy = nameof(Permission.ViewReports))] async (AccountAndTaxService service, Guid id, DateOnly from, DateOnly to, CancellationToken ct) => Results.Ok(await service.CustomerStatementAsync(id, from, to, ct)));
protectedApi.MapPost("/accounts/customers/{id:guid}/repayments", [Authorize(Policy = nameof(Permission.CompleteSale))] async (AccountAndTaxService service, Guid id, RepaymentRequest request, CancellationToken ct) => Results.Ok(await service.RecordRepaymentAsync(id, request, ct)));

protectedApi.MapGet("/inventory/balances", async (InventoryService service, CancellationToken cancellationToken) => Results.Ok(await service.BalancesAsync(cancellationToken)));
protectedApi.MapGet("/inventory/movements", [Authorize(Policy = nameof(Permission.ViewReports))] async (InventoryService service, DateOnly from, DateOnly to, Guid? warehouseId, Guid? productId, CancellationToken ct) => Results.Ok(await service.MovementsAsync(from, to, warehouseId, productId, ct)));
protectedApi.MapGet("/inventory/warehouses", [Authorize(Policy = nameof(Permission.ManageInventory))] async (InventoryService service, CancellationToken ct) => Results.Ok(await service.WarehousesAsync(ct)));
protectedApi.MapPost("/inventory/transfers", [Authorize(Policy = nameof(Permission.ManageInventory))] async (InventoryService service, StockTransferRequest request, CancellationToken ct) => Results.Ok(await service.TransferAsync(request, ct)));
protectedApi.MapPost("/inventory/counts", [Authorize(Policy = nameof(Permission.ManageInventory))] async (InventoryService service, StockCountRequest request, CancellationToken ct) => Results.Ok(await service.CountAsync(request, ct)));
protectedApi.MapPost("/purchases", [Authorize(Policy = nameof(Permission.ManageInventory))] async (PurchaseReceiptService service, PurchaseReceiptRequest request, CancellationToken ct) => Results.Ok(await service.RecordAsync(request, ct)));
protectedApi.MapPost("/purchases/bulk", [Authorize(Policy = nameof(Permission.ManageInventory))] async (PurchaseReceiptRequest[] requests, IServiceScopeFactory scopes, CancellationToken ct) => Results.Ok(await PurchaseBatch.ExecuteAsync(requests, scopes, ct)));
protectedApi.MapGet("/purchases", [Authorize(Policy = nameof(Permission.ManageInventory))] async (PurchaseReceiptService service, DateOnly? from, DateOnly? to, string? supplier, Guid? categoryId, string? brand, string? unit, Guid? locationId, CancellationToken ct) => Results.Ok(await service.ListAsync(ct, from, to, supplier, categoryId, brand, unit, locationId)));
protectedApi.MapGet("/purchases/{id:guid}", [Authorize(Policy = nameof(Permission.ManageInventory))] async (PurchaseReceiptService service, Guid id, CancellationToken ct) => Results.Ok(await service.GetAsync(id, false, ct)));
protectedApi.MapPost("/purchases/returns", [Authorize(Policy = nameof(Permission.ManageInventory))] async (PurchaseReceiptService service, PurchaseReturnRequest request, CancellationToken ct) => Results.Ok(await service.ReturnAsync(request, ct)));
protectedApi.MapGet("/purchases/{id:guid}/invoice", [Authorize(Policy = nameof(Permission.ManageInventory))] async (PurchaseReceiptService service, Guid id, CancellationToken ct) => { var invoice = await service.GetInvoiceAttachmentAsync(id, ct); return Results.File(invoice.Content, "application/pdf", invoice.Name); });
protectedApi.MapPost("/supplier-payments", [Authorize(Policy = nameof(Permission.ManageInventory))] async (AccountAndTaxService service, SupplierPaymentRequest request, CancellationToken ct) => { await service.RecordSupplierPaymentAsync(request, ct); return Results.Ok(new { recorded = true }); });
protectedApi.MapGet("/supplier-payments", [Authorize(Policy = nameof(Permission.ManageInventory))] async (AccountAndTaxService service, CancellationToken ct) => Results.Ok(await service.SupplierPaymentsAsync(ct)));
protectedApi.MapGet("/reports/accounting-export", [Authorize(Policy = nameof(Permission.ViewReports))] async (AccountAndTaxService service, DateOnly from, DateOnly to, CancellationToken ct) => Results.Ok(await service.AccountingExportAsync(from, to, ct)));
protectedApi.MapGet("/reports/gst", [Authorize(Policy = nameof(Permission.ViewReports))] async (AccountAndTaxService service, DateOnly from, DateOnly to, CancellationToken ct) => Results.Ok(await service.GstAsync(from, to, ct)));
protectedApi.MapGet("/reports/gst.csv", [Authorize(Policy = nameof(Permission.ViewReports))] async (AccountAndTaxService service, DateOnly from, DateOnly to, CancellationToken ct) => Results.File(System.Text.Encoding.UTF8.GetBytes(await service.GstCsvAsync(from, to, ct)), "text/csv", $"pilot-gst-preparation-{from:yyyyMMdd}-{to:yyyyMMdd}.csv"));
protectedApi.MapPost("/inventory/opening-stock", [Authorize(Policy = nameof(Permission.ManageInventory))] async (InventoryService service, OpeningStockRequest request, CancellationToken cancellationToken) =>
    Results.Created("/api/v1/inventory/transactions", await service.AddOpeningStockAsync(request, cancellationToken)));
protectedApi.MapPost("/inventory/adjustments", [Authorize(Policy = nameof(Permission.ManageInventory))] async (InventoryService service, StockAdjustmentRequest request, CancellationToken cancellationToken) =>
    Results.Created("/api/v1/inventory/transactions", await service.AdjustAsync(request, cancellationToken)));

protectedApi.MapPost("/sales/complete", [Authorize(Policy = nameof(Permission.CompleteSale))] async (CompleteSaleService service, CompleteSaleRequest request, CancellationToken cancellationToken) =>
    Results.Created("/api/v1/sales", await service.CompleteAsync(request, cancellationToken)));
protectedApi.MapPost("/sales/hold", [Authorize(Policy = nameof(Permission.CompleteSale))] async (CompleteSaleService service, HoldSaleRequest request, CancellationToken cancellationToken) =>
    Results.Created("/api/v1/sales/held", await service.HoldAsync(request, cancellationToken)));
protectedApi.MapPut("/sales/{id:guid}/cart", [Authorize(Policy = nameof(Permission.CompleteSale))] async (CompleteSaleService service, Guid id, HoldSaleRequest request, CancellationToken cancellationToken) =>
    Results.Ok(await service.HoldAsync(request, cancellationToken, id)));
protectedApi.MapPost("/sales/{id:guid}/complete-held", [Authorize(Policy = nameof(Permission.CompleteSale))] async (CompleteSaleService service, Guid id, CompleteHeldSaleRequest request, CancellationToken cancellationToken) =>
    Results.Created($"/api/v1/sales/{id}", await service.CompleteHeldAsync(id, request, cancellationToken)));
protectedApi.MapGet("/sales", [Authorize(Policy = "ReadSales")] async (CompleteSaleService service, SaleStatus? status, DateTimeOffset? fromUtc, DateTimeOffset? toUtc, CancellationToken cancellationToken) =>
    Results.Ok(await service.ListAsync(status, fromUtc, toUtc, cancellationToken)));
protectedApi.MapGet("/sales/history", [Authorize(Policy = "ReadSales")] async (CompleteSaleService service, string? invoice, Guid? customerId, Guid? terminalId, PaymentMethod? method, DateTimeOffset? fromUtc, DateTimeOffset? toUtc, int? page, int? pageSize, Guid? categoryId, string? brand, string? unit, Guid? locationId, CancellationToken cancellationToken) =>
    Results.Ok(await service.HistoryAsync(invoice, customerId, terminalId, method, fromUtc, toUtc, page ?? 1, pageSize ?? 20, cancellationToken, categoryId, brand, unit, locationId)));
protectedApi.MapGet("/sales/history/summary", [Authorize(Policy = nameof(Permission.ViewReports))] async (CompleteSaleService service, string? invoice, Guid? customerId, Guid? terminalId, PaymentMethod? method, DateTimeOffset? fromUtc, DateTimeOffset? toUtc, Guid? categoryId, string? brand, string? unit, Guid? locationId, CancellationToken cancellationToken) =>
    Results.Ok(await service.HistorySummaryAsync(invoice, customerId, terminalId, method, fromUtc, toUtc, cancellationToken, categoryId, brand, unit, locationId)));

protectedApi.MapGet("/reports/today", [Authorize(Policy = nameof(Permission.ViewReports))] async (ReportingService service, CancellationToken cancellationToken) =>
    Results.Ok(await service.TodayAsync(cancellationToken)));

protectedApi.MapGet("/sales/{id:guid}/corrections", [Authorize(Policy = "ReadRetailCorrections")] async (SaleCorrectionService service, Guid id, CancellationToken ct) => Results.Ok(await service.HistoryAsync(id, ct)));
protectedApi.MapGet("/reports/sales-corrections", [Authorize(Policy = nameof(Permission.ViewReports))] async (SaleCorrectionService service, DateOnly from, DateOnly to, CancellationToken ct) => Results.Ok(await service.ReportAsync(from, to, ct)));
protectedApi.MapPost("/sales/{id:guid}/returns/quote", [Authorize(Policy = nameof(Permission.ProcessReturns))] async (SaleCorrectionService service, Guid id, CorrectionRequest request, CancellationToken ct) => Results.Ok(await service.QuoteAsync(id, request, false, ct)));
protectedApi.MapPost("/sales/{id:guid}/returns", [Authorize(Policy = nameof(Permission.ProcessReturns))] async (SaleCorrectionService service, Guid id, CorrectionRequest request, CancellationToken ct) => Results.Ok(await service.CreateAsync(id, request, false, ct)));
protectedApi.MapPost("/sales/{id:guid}/void/quote", [Authorize(Policy = nameof(Permission.VoidSales))] async (SaleCorrectionService service, Guid id, CorrectionRequest request, CancellationToken ct) => Results.Ok(await service.QuoteAsync(id, request, true, ct)));
protectedApi.MapPost("/sales/{id:guid}/void", [Authorize(Policy = nameof(Permission.VoidSales))] async (SaleCorrectionService service, Guid id, CorrectionRequest request, CancellationToken ct) => Results.Ok(await service.CreateAsync(id, request, true, ct)));
var cashDrawers = protectedApi.MapGroup("/cash-drawers").RequireAuthorization(nameof(Permission.ManageCashDrawer));
cashDrawers.MapGet("/terminals/{terminalId:guid}", async (CashDrawerService service, Guid terminalId, CancellationToken ct) => Results.Ok(await service.ListAsync(terminalId, ct)));
cashDrawers.MapPost("/terminals/{terminalId:guid}/open", async (CashDrawerService service, Guid terminalId, OpenDrawerRequest request, CancellationToken ct) => Results.Ok(await service.OpenAsync(terminalId, request, ct)));
cashDrawers.MapPost("/{id:guid}/close", async (CashDrawerService service, Guid id, CloseDrawerRequest request, CancellationToken ct) => Results.Ok(await service.CloseAsync(id, request, ct)));
cashDrawers.MapPost("/{id:guid}/movements", async (CashDrawerService service, Guid id, DrawerMovementRequest request, CancellationToken ct) => Results.Ok(await service.MoveAsync(id, request, ct)));

var liquor = protectedApi.MapGroup("/liquor");
liquor.MapGet("/items", async (LiquorService service, CancellationToken ct) => Results.Ok(await service.ItemsAsync(ct)));
liquor.MapGet("/warehouses", async (LiquorService service, CancellationToken ct) => Results.Ok(await service.WarehousesAsync(ct)));
liquor.MapPut("/items/{id:guid}", [Authorize(Policy = nameof(Permission.ManageCatalog))] async (LiquorService service, Guid id, LiquorProfileRequest request, CancellationToken ct) => Results.Ok(await service.SaveProfileAsync(id, request, ct)));
liquor.MapGet("/documents", [Authorize(Policy = nameof(Permission.ManageInventory))] async (LiquorService service, CancellationToken ct) => Results.Ok(await service.DocumentsAsync(ct)));
liquor.MapPost("/documents", [Authorize(Policy = nameof(Permission.ManageInventory))] async (LiquorService service, StockDocumentRequest request, CancellationToken ct) => Results.Ok(await service.RecordAsync(request, ct)));
liquor.MapGet("/stock-book", [Authorize(Policy = nameof(Permission.ViewReports))] async (LiquorService service, Guid warehouseId, DateOnly from, DateOnly to, CancellationToken ct) => Results.Ok(await service.StockBookAsync(warehouseId, from, to, ct)));

var people = protectedApi.MapGroup("/people");
var stores = protectedApi.MapGroup("/stores").RequireAuthorization(nameof(Permission.ManageSettings));
stores.MapGet("", async (StoreService service, CancellationToken ct) => Results.Ok(await service.ListAsync(ct)));
stores.MapGet("/workers", [Authorize(Policy = nameof(Permission.ManageEmployees))] async (StoreService service, CancellationToken ct) => Results.Ok(await service.WorkersAsync(ct)));
stores.MapPost("", async (StoreService service, StoreCreateRequest request, CancellationToken ct) => Results.Ok(await service.CreateAsync(request, ct)));
stores.MapPut("/{id:guid}", async (StoreService service, Guid id, StoreUpdateRequest request, CancellationToken ct) => Results.Ok(await service.UpdateAsync(id, request, ct)));
people.MapGet("/me", async (AttendanceService service, CancellationToken ct) => Results.Ok(await service.MeAsync(ct)));
people.MapPost("/me/attendance-profile", [Authorize(Policy = nameof(Permission.ManageEmployees))] async (AttendanceService service, EnableSelfAttendanceRequest request, CancellationToken ct) => Results.Ok(await service.EnableSelfAsync(request, ct)));
people.MapPost("/me/attendance/check-in", async (AttendanceService service, CancellationToken ct) => Results.Ok(await service.CheckInAsync(ct)));
people.MapPost("/me/attendance/check-out", async (AttendanceService service, CancellationToken ct) => Results.Ok(await service.CheckOutAsync(ct)));
people.MapPost("/me/attendance/break-in", async (AttendanceService service, CancellationToken ct) => Results.Ok(await service.BreakInAsync(ct)));
people.MapPost("/me/attendance/break-out", async (AttendanceService service, CancellationToken ct) => Results.Ok(await service.BreakOutAsync(ct)));
people.MapGet("/me/pay-slips", async (PayrollService service, CancellationToken ct) => Results.Ok(await service.MyListAsync(ct)));
var employeeManagement = people.MapGroup("").RequireAuthorization(nameof(Permission.ManageEmployees));
protectedApi.MapGet("/reports/workers", [Authorize(Policy = nameof(Permission.ViewReports))] async (WorkerReportService service, DateOnly from, DateOnly to, Guid? locationId, CancellationToken ct) => Results.Ok(await service.GetAsync(from, to, locationId, ct)));
employeeManagement.MapGet("/locations", async (EmployeeService service, CancellationToken ct) => Results.Ok(await service.LocationsAsync(ct)));
employeeManagement.MapGet("/employees", async (EmployeeService service, string? q, bool? isActive, int? page, CancellationToken ct) => Results.Ok(await service.ListAsync(q, isActive, page ?? 1, ct)));
employeeManagement.MapPost("/employees", async (EmployeeService service, CreateEmployeeRequest request, CancellationToken ct) => Results.Ok(await service.CreateAsync(request, ct)));
employeeManagement.MapPut("/employees/{id:guid}", async (EmployeeService service, Guid id, UpdateEmployeeRequest request, CancellationToken ct) => Results.Ok(await service.UpdateAsync(id, request, ct)));
employeeManagement.MapGet("/attendance/day", async (AttendanceService service, DateOnly date, CancellationToken ct) => Results.Ok(await service.DayAsync(date, ct)));
employeeManagement.MapPut("/attendance", async (AttendanceService service, SaveAttendanceRequest request, CancellationToken ct) => Results.Ok(await service.SaveAsync(request, ct)));
employeeManagement.MapGet("/pay-slips", async (PayrollService service, int year, int month, CancellationToken ct) => Results.Ok(await service.ListAsync(year, month, ct)));
employeeManagement.MapPost("/pay-slips/generate", async (PayrollService service, int year, int month, CancellationToken ct) => Results.Ok(await service.GenerateAsync(year, month, ct)));

app.Run();

public partial class Program;
