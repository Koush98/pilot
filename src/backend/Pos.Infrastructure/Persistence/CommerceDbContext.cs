using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;

namespace Pos.Infrastructure.Persistence;

public sealed class CommerceDbContext : DbContext
{
    public CommerceDbContext(DbContextOptions<CommerceDbContext> options) : base(options) { }

    public DbSet<Tenant> Tenants => Set<Tenant>();
    public DbSet<PortalSubscription> PortalSubscriptions => Set<PortalSubscription>();
    public DbSet<PortalPayment> PortalPayments => Set<PortalPayment>();
    public DbSet<PortalPlanSettings> PortalPlanSettings => Set<PortalPlanSettings>();
    public DbSet<PortalMailSettings> PortalMailSettings => Set<PortalMailSettings>();
    public DbSet<Organization> Organizations => Set<Organization>();
    public DbSet<Business> Businesses => Set<Business>();
    public DbSet<Location> Locations => Set<Location>();
    public DbSet<Terminal> Terminals => Set<Terminal>();
    public DbSet<Warehouse> Warehouses => Set<Warehouse>();
    public DbSet<Role> Roles => Set<Role>();
    public DbSet<RolePermission> RolePermissions => Set<RolePermission>();
    public DbSet<User> Users => Set<User>();
    public DbSet<PasswordResetToken> PasswordResetTokens => Set<PasswordResetToken>();
    public DbSet<UserRole> UserRoles => Set<UserRole>();
    public DbSet<Category> Categories => Set<Category>();
    public DbSet<TaxCategory> TaxCategories => Set<TaxCategory>();
    public DbSet<Product> Products => Set<Product>();
    public DbSet<Customer> Customers => Set<Customer>();
    public DbSet<Supplier> Suppliers => Set<Supplier>();
    public DbSet<Sale> Sales => Set<Sale>();
    public DbSet<SaleLine> SaleLines => Set<SaleLine>();
    public DbSet<Payment> Payments => Set<Payment>();
    public DbSet<CustomerAccountEntry> CustomerAccountEntries => Set<CustomerAccountEntry>();
    public DbSet<SupplierPayment> SupplierPayments => Set<SupplierPayment>();
    public DbSet<InventoryTransaction> InventoryTransactions => Set<InventoryTransaction>();
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();
    public DbSet<OutboxEvent> OutboxEvents => Set<OutboxEvent>();
    public DbSet<InvoiceSequence> InvoiceSequences => Set<InvoiceSequence>();
    public DbSet<TerminalDevice> TerminalDevices => Set<TerminalDevice>();
    public DbSet<SyncChange> SyncChanges => Set<SyncChange>();
    public DbSet<SaleCorrection> SaleCorrections => Set<SaleCorrection>();
    public DbSet<SaleCorrectionLine> SaleCorrectionLines => Set<SaleCorrectionLine>();
    public DbSet<SaleRefund> SaleRefunds => Set<SaleRefund>();
    public DbSet<CashDrawerSession> CashDrawerSessions => Set<CashDrawerSession>();
    public DbSet<CashDrawerMovement> CashDrawerMovements => Set<CashDrawerMovement>();
    public DbSet<LiquorProduct> LiquorProducts => Set<LiquorProduct>();
    public DbSet<LiquorStockDocument> LiquorStockDocuments => Set<LiquorStockDocument>();
    public DbSet<LiquorStockLine> LiquorStockLines => Set<LiquorStockLine>();
    public DbSet<Employee> Employees => Set<Employee>();
    public DbSet<EmployeeAttendance> EmployeeAttendances => Set<EmployeeAttendance>();
    public DbSet<EmployeePaySlip> EmployeePaySlips => Set<EmployeePaySlip>();
    public DbSet<PurchaseReceipt> PurchaseReceipts => Set<PurchaseReceipt>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.HasPostgresExtension("uuid-ossp");

        modelBuilder.Entity<PortalSubscription>(entity =>
        {
            entity.ToTable("portal_subscriptions");
            entity.HasKey(x => x.TenantId);
            entity.HasOne<Tenant>().WithMany().HasForeignKey(x => x.TenantId).OnDelete(DeleteBehavior.Restrict);
            entity.Property(x => x.PlanName).HasMaxLength(80).IsRequired();
            entity.Property(x => x.Status).HasConversion<string>().HasMaxLength(24).IsRequired();
            entity.Property(x => x.Amount).HasPrecision(18, 2);
            entity.Property(x => x.Currency).HasMaxLength(3).IsRequired();
            entity.Property(x => x.BillingEmail).HasMaxLength(220);
            entity.Property(x => x.Notes).HasMaxLength(1000);
            entity.Property(x => x.Version).IsConcurrencyToken();
            entity.HasIndex(x => new { x.Status, x.RenewsOn });
        });
        modelBuilder.Entity<PortalMailSettings>(entity =>
        {
            entity.ToTable("portal_mail_settings");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Id).HasMaxLength(16);
            entity.Property(x => x.Host).HasMaxLength(255);
            entity.Property(x => x.SenderName).HasMaxLength(160);
            entity.Property(x => x.SenderEmail).HasMaxLength(220);
            entity.Property(x => x.Username).HasMaxLength(220);
            entity.Property(x => x.PasswordCiphertext).HasMaxLength(2048);
            entity.Property(x => x.ReminderSubject).HasMaxLength(200);
            entity.Property(x => x.ReminderBody).HasMaxLength(5000);
            entity.Property(x => x.Version).IsConcurrencyToken();
        });
        modelBuilder.Entity<PortalPayment>(entity =>
        {
            entity.ToTable("portal_payments");
            entity.HasKey(x => x.Id);
            entity.HasOne<Tenant>().WithMany().HasForeignKey(x => x.TenantId).OnDelete(DeleteBehavior.Restrict);
            entity.Property(x => x.Amount).HasPrecision(18, 2);
            entity.Property(x => x.Currency).HasMaxLength(3).IsRequired();
            entity.Property(x => x.Method).HasMaxLength(24).IsRequired();
            entity.Property(x => x.Status).HasConversion<string>().HasMaxLength(20).IsRequired();
            entity.Property(x => x.ProviderOrderId).HasMaxLength(100);
            entity.Property(x => x.ProviderPaymentId).HasMaxLength(100);
            entity.Property(x => x.Reference).HasMaxLength(160);
            entity.Property(x => x.Notes).HasMaxLength(500);
            entity.HasIndex(x => new { x.TenantId, x.CreatedAtUtc });
            entity.HasIndex(x => x.ProviderOrderId).IsUnique().HasFilter("\"ProviderOrderId\" IS NOT NULL");
            entity.HasIndex(x => x.ProviderPaymentId).IsUnique().HasFilter("\"ProviderPaymentId\" IS NOT NULL");
            entity.HasIndex(x => x.Reference).IsUnique().HasFilter("\"Reference\" IS NOT NULL AND \"Status\" IN ('Pending', 'Paid')");
        });
        modelBuilder.Entity<PortalPlanSettings>(entity =>
        {
            entity.ToTable("portal_plan_settings");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Id).HasMaxLength(16);
            entity.Property(x => x.PlanName).HasMaxLength(80).IsRequired();
            entity.Property(x => x.Amount).HasPrecision(18, 2);
            entity.Property(x => x.Currency).HasMaxLength(3).IsRequired();
            entity.Property(x => x.Version).IsConcurrencyToken();
        });
        ConfigureTenantEntity<PurchaseReceipt>(modelBuilder, "purchase_receipts");
        modelBuilder.Entity<PurchaseReceipt>(e =>
        {
            e.HasIndex(x => new { x.TenantId, x.ClientGeneratedId }).IsUnique();
            e.Property(x => x.RequestHash).HasMaxLength(64).IsRequired();
            e.Property(x => x.SupplierName).HasMaxLength(160).IsRequired();
            e.Property(x => x.InvoiceNumber).HasMaxLength(100).IsRequired();
            e.Property(x => x.TaxableAmount).HasPrecision(18, 2); e.Property(x => x.CgstAmount).HasPrecision(18, 2); e.Property(x => x.SgstAmount).HasPrecision(18, 2); e.Property(x => x.IgstAmount).HasPrecision(18, 2); e.Property(x => x.GrandTotal).HasPrecision(18, 2); e.Property(x => x.PaidAmount).HasPrecision(18, 2); e.Property(x => x.SupplierGstin).HasMaxLength(15); e.Property(x => x.InvoiceAttachmentName).HasMaxLength(255); e.Property(x => x.InvoiceAttachment).HasColumnType("bytea");
            e.HasOne<Location>().WithMany().HasForeignKey(x => new { x.TenantId, x.LocationId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<Warehouse>().WithMany().HasForeignKey(x => new { x.TenantId, x.WarehouseId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
        });

        ConfigureTenantEntity<Employee>(modelBuilder, "employees");
        modelBuilder.Entity<Employee>(e =>
        {
            e.Property(x => x.Code).HasMaxLength(32);
            e.Property(x => x.DisplayName).HasMaxLength(160);
            e.Property(x => x.JobTitle).HasMaxLength(100);
            e.Property(x => x.Address).HasMaxLength(320).IsRequired();
            e.Property(x => x.MonthlySalary).HasPrecision(18, 2);
            e.Property(x => x.RequestHash).HasMaxLength(64);
            e.HasIndex(x => new { x.TenantId, x.Code }).IsUnique();
            e.HasIndex(x => new { x.TenantId, x.ClientGeneratedId }).IsUnique();
            e.HasIndex(x => new { x.TenantId, x.UserId }).IsUnique();
            e.HasIndex(x => new { x.TenantId, x.DisplayName, x.Id });
            e.HasOne<Location>().WithMany().HasForeignKey(x => new { x.TenantId, x.LocationId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<User>().WithMany().HasForeignKey(x => new { x.TenantId, x.UserId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
        });

        ConfigureTenantEntity<EmployeeAttendance>(modelBuilder, "employee_attendances");
        modelBuilder.Entity<EmployeeAttendance>(e =>
        {
            e.Property(x => x.Status).HasConversion<string>().HasMaxLength(24).IsRequired();
            e.Property(x => x.Note).HasMaxLength(300).IsRequired();
            e.HasIndex(x => new { x.TenantId, x.EmployeeId, x.BusinessDate }).IsUnique();
            e.HasIndex(x => new { x.TenantId, x.BusinessDate });
            e.HasOne<Employee>().WithMany().HasForeignKey(x => new { x.TenantId, x.EmployeeId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
        });

        ConfigureTenantEntity<EmployeePaySlip>(modelBuilder, "employee_pay_slips");
        modelBuilder.Entity<EmployeePaySlip>(e =>
        {
            e.Property(x => x.MonthlySalary).HasPrecision(18, 2);
            e.Property(x => x.GrossPay).HasPrecision(18, 2);
            e.Property(x => x.Deduction).HasPrecision(18, 2);
            e.Property(x => x.NetPay).HasPrecision(18, 2);
            e.HasIndex(x => new { x.TenantId, x.EmployeeId, x.PeriodStart }).IsUnique();
            e.HasIndex(x => new { x.TenantId, x.PeriodStart });
            e.HasOne<Employee>().WithMany().HasForeignKey(x => new { x.TenantId, x.EmployeeId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
        });

        ConfigureTenantEntity<LiquorProduct>(modelBuilder, "liquor_products");
        ConfigureTenantEntity<LiquorStockDocument>(modelBuilder, "liquor_stock_documents");
        ConfigureTenantEntity<LiquorStockLine>(modelBuilder, "liquor_stock_lines");
        modelBuilder.Entity<LiquorProduct>(e =>
        {
            e.HasIndex(x => new { x.TenantId, x.ProductId }).IsUnique();
            e.HasOne<Product>().WithMany().HasForeignKey(x => new { x.TenantId, x.ProductId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
            e.Property(x => x.Brand).HasMaxLength(160); e.Property(x => x.Manufacturer).HasMaxLength(160);
            e.Property(x => x.LiquorClass).HasMaxLength(8); e.Property(x => x.ExciseCode).HasMaxLength(100);
        });
        modelBuilder.Entity<LiquorStockDocument>(e =>
        {
            e.HasIndex(x => new { x.TenantId, x.ClientGeneratedId }).IsUnique();
            e.HasIndex(x => new { x.TenantId, x.BusinessDate });
            e.Property(x => x.Kind).HasMaxLength(32); e.Property(x => x.Number).HasMaxLength(40);
            e.Property(x => x.RequestHash).HasMaxLength(64); e.Property(x => x.Reason).HasMaxLength(300);
            e.Property(x => x.Supplier).HasMaxLength(160); e.Property(x => x.Invoice).HasMaxLength(100); e.Property(x => x.TransportPass).HasMaxLength(100);
            e.HasOne<Terminal>().WithMany().HasForeignKey(x => new { x.TenantId, x.TerminalId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<Warehouse>().WithMany().HasForeignKey(x => new { x.TenantId, x.WarehouseId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<Warehouse>().WithMany().HasForeignKey(x => new { x.TenantId, x.DestinationWarehouseId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
        });
        modelBuilder.Entity<LiquorStockLine>(e =>
        {
            e.HasIndex(x => new { x.TenantId, x.DocumentId, x.ProductId }).IsUnique();
            e.Property(x => x.ProductName).HasMaxLength(300); e.Property(x => x.Brand).HasMaxLength(160);
            e.Property(x => x.LiquorClass).HasMaxLength(8); e.Property(x => x.ExciseCode).HasMaxLength(100); e.Property(x => x.Bottles).HasPrecision(18, 3);
            e.HasOne<LiquorStockDocument>().WithMany().HasForeignKey(x => new { x.TenantId, x.DocumentId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<Product>().WithMany().HasForeignKey(x => new { x.TenantId, x.ProductId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
        });

        ConfigureTenantEntity<Organization>(modelBuilder, "organizations");
        ConfigureTenantEntity<Business>(modelBuilder, "businesses");
        ConfigureTenantEntity<Location>(modelBuilder, "locations");
        ConfigureTenantEntity<Terminal>(modelBuilder, "terminals");
        ConfigureTenantEntity<Warehouse>(modelBuilder, "warehouses");
        ConfigureTenantEntity<Role>(modelBuilder, "roles");
        ConfigureTenantEntity<User>(modelBuilder, "users");
        ConfigureTenantEntity<PasswordResetToken>(modelBuilder, "password_reset_tokens");
        ConfigureTenantEntity<Category>(modelBuilder, "categories");
        ConfigureTenantEntity<TaxCategory>(modelBuilder, "tax_categories");
        ConfigureTenantEntity<Product>(modelBuilder, "products");
        ConfigureTenantEntity<Customer>(modelBuilder, "customers");
        ConfigureTenantEntity<Sale>(modelBuilder, "sales");
        ConfigureTenantEntity<SaleLine>(modelBuilder, "sale_lines");
        ConfigureTenantEntity<Payment>(modelBuilder, "payments");
        ConfigureTenantEntity<CustomerAccountEntry>(modelBuilder, "customer_account_entries");
        ConfigureTenantEntity<SupplierPayment>(modelBuilder, "supplier_payments");
        ConfigureTenantEntity<InventoryTransaction>(modelBuilder, "inventory_transactions");
        ConfigureTenantEntity<AuditLog>(modelBuilder, "audit_logs");
        ConfigureTenantEntity<OutboxEvent>(modelBuilder, "outbox_events");
        ConfigureTenantEntity<TerminalDevice>(modelBuilder, "terminal_devices");
        ConfigureTenantEntity<SyncChange>(modelBuilder, "sync_changes");
        ConfigureTenantEntity<SaleCorrection>(modelBuilder, "sale_corrections");
        ConfigureTenantEntity<SaleCorrectionLine>(modelBuilder, "sale_correction_lines");
        ConfigureTenantEntity<SaleRefund>(modelBuilder, "sale_refunds");
        ConfigureTenantEntity<CashDrawerSession>(modelBuilder, "cash_drawer_sessions");
        ConfigureTenantEntity<CashDrawerMovement>(modelBuilder, "cash_drawer_movements");

        modelBuilder.Entity<SaleCorrection>(entity =>
        {
            entity.Property(x => x.RequestHash).HasMaxLength(64);
            entity.Property(x => x.Number).HasMaxLength(40);
            entity.Property(x => x.Kind).HasMaxLength(16);
            entity.Property(x => x.Reason).HasMaxLength(300);
            entity.Property(x => x.Total).HasPrecision(18, 2);
            entity.HasIndex(x => new { x.TenantId, x.TerminalId, x.ClientGeneratedId }).IsUnique();
            entity.HasIndex(x => new { x.TenantId, x.Number }).IsUnique();
            entity.HasIndex(x => new { x.TenantId, x.SaleId });
            entity.HasIndex(x => new { x.TenantId, x.OccurredAtUtc });
            entity.HasOne<Sale>().WithMany().HasForeignKey(x => new { x.TenantId, x.SaleId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
            entity.HasOne<Terminal>().WithMany().HasForeignKey(x => new { x.TenantId, x.TerminalId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
        });
        modelBuilder.Entity<SaleCorrectionLine>(entity =>
        {
            entity.Property(x => x.Quantity).HasPrecision(18, 3);
            foreach (var name in new[] { "DiscountAmount", "TaxableAmount", "CgstAmount", "SgstAmount", "IgstAmount", "Total" }) entity.Property<decimal>(name).HasPrecision(18, 2);
            entity.HasIndex(x => new { x.TenantId, x.CorrectionId, x.SaleLineId }).IsUnique();
            entity.HasOne<SaleCorrection>().WithMany().HasForeignKey(x => new { x.TenantId, x.CorrectionId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
            entity.HasOne<SaleLine>().WithMany().HasForeignKey(x => new { x.TenantId, x.SaleLineId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
            entity.HasOne<Warehouse>().WithMany().HasForeignKey(x => new { x.TenantId, x.WarehouseId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
        });
        modelBuilder.Entity<SaleRefund>(entity =>
        {
            entity.Property(x => x.Method).HasConversion<string>().HasMaxLength(32);
            entity.Property(x => x.Amount).HasPrecision(18, 2);
            entity.Property(x => x.Reference).HasMaxLength(160);
            entity.HasIndex(x => new { x.TenantId, x.CorrectionId, x.Method }).IsUnique();
            entity.HasOne<SaleCorrection>().WithMany().HasForeignKey(x => new { x.TenantId, x.CorrectionId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
        });
        modelBuilder.Entity<CashDrawerSession>(entity =>
        {
            foreach (var name in new[] { "OpeningFloat", "ExpectedAtClose", "CountedAtClose", "Variance" }) entity.Property(name).HasPrecision(18, 2);
            entity.Property(x => x.OpenRequestHash).HasMaxLength(64);
            entity.Property(x => x.CloseRequestHash).HasMaxLength(64);
            entity.Property(x => x.CloseNote).HasMaxLength(300);
            entity.HasIndex(x => new { x.TenantId, x.TerminalId }).IsUnique().HasFilter("\"ClosedAtUtc\" IS NULL");
            entity.HasIndex(x => new { x.TenantId, x.TerminalId, x.OpenCommandId }).IsUnique();
            entity.HasOne<Terminal>().WithMany().HasForeignKey(x => new { x.TenantId, x.TerminalId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
        });
        modelBuilder.Entity<CashDrawerMovement>(entity =>
        {
            entity.Property(x => x.Kind).HasMaxLength(16);
            entity.Property(x => x.Reason).HasMaxLength(300);
            entity.Property(x => x.RequestHash).HasMaxLength(64);
            entity.Property(x => x.AmountDelta).HasPrecision(18, 2);
            entity.HasIndex(x => new { x.TenantId, x.SessionId, x.SourceId }).IsUnique();
            entity.HasOne<CashDrawerSession>().WithMany().HasForeignKey(x => new { x.TenantId, x.SessionId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<TerminalDevice>(entity =>
        {
            entity.HasIndex(x => new { x.TenantId, x.DeviceId }).IsUnique();
            entity.HasIndex(x => new { x.TenantId, x.TerminalId }).IsUnique();
            entity.HasOne<Terminal>().WithMany().HasForeignKey(x => new { x.TenantId, x.TerminalId })
                .HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
        });
        modelBuilder.Entity<SyncChange>(entity =>
        {
            entity.Property(x => x.Sequence).UseIdentityByDefaultColumn();
            entity.Property(x => x.EventType).HasMaxLength(160);
            entity.Property(x => x.PayloadJson).HasColumnType("jsonb");
            entity.HasIndex(x => new { x.TenantId, x.Sequence }).IsUnique();
            entity.HasIndex(x => new { x.TenantId, x.EventId }).IsUnique();
            entity.HasOne<OutboxEvent>().WithMany().HasForeignKey(x => new { x.TenantId, x.EventId })
                .HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<Tenant>(entity =>
        {
            entity.ToTable("tenants");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Name).HasMaxLength(160).IsRequired();
            entity.Property(x => x.Status).HasConversion<string>().HasMaxLength(32).IsRequired();
        });

        modelBuilder.Entity<Organization>(entity =>
        {
            entity.Property(x => x.Name).HasMaxLength(160).IsRequired();
            entity.Property(x => x.LegalName).HasMaxLength(220).IsRequired();
            entity.Property(x => x.Gstin).HasMaxLength(15);
            entity.HasOne<Tenant>().WithMany().HasForeignKey(x => x.TenantId).OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<Business>(entity =>
        {
            entity.Property(x => x.Name).HasMaxLength(160).IsRequired();
            entity.Property(x => x.BusinessType).HasConversion<string>().HasMaxLength(32).IsRequired();
            entity.HasIndex(x => new { x.TenantId, x.OrganizationId, x.Name }).IsUnique();
            entity.HasOne<Organization>().WithMany().HasForeignKey(x => new { x.TenantId, x.OrganizationId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<Location>(entity =>
        {
            entity.Property(x => x.Name).HasMaxLength(160).IsRequired();
            entity.Property(x => x.Code).HasMaxLength(40).IsRequired();
            entity.Property(x => x.StateCode).HasMaxLength(8).IsRequired();
            entity.Property(x => x.Address).HasMaxLength(500);
            entity.Property(x => x.Contact).HasMaxLength(160);
            entity.Property(x => x.CashierMaxDiscountPercent).HasPrecision(9, 6);
            entity.Property(x => x.ManagerMaxDiscountPercent).HasPrecision(9, 6);
            entity.HasIndex(x => new { x.TenantId, x.Code }).IsUnique();
            entity.HasIndex(x => x.DefaultSalesWarehouseId);
            entity.HasOne<Organization>().WithMany().HasForeignKey(x => new { x.TenantId, x.OrganizationId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
            entity.HasOne<Business>().WithMany().HasForeignKey(x => new { x.TenantId, x.BusinessId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<Terminal>(entity =>
        {
            entity.Property(x => x.Name).HasMaxLength(160).IsRequired();
            entity.Property(x => x.DeviceCode).HasMaxLength(80).IsRequired();
            entity.Property(x => x.Status).HasConversion<string>().HasMaxLength(32).IsRequired();
            entity.HasIndex(x => new { x.TenantId, x.DeviceCode }).IsUnique();
            entity.HasOne<Location>().WithMany().HasForeignKey(x => new { x.TenantId, x.LocationId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<Warehouse>(entity =>
        {
            entity.Property(x => x.Name).HasMaxLength(160).IsRequired();
            entity.Property(x => x.Code).HasMaxLength(40).IsRequired();
            entity.HasIndex(x => new { x.TenantId, x.Code }).IsUnique();
            entity.HasOne<Location>().WithMany().HasForeignKey(x => new { x.TenantId, x.LocationId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<Role>(entity =>
        {
            entity.Property(x => x.Name).HasMaxLength(80).IsRequired();
            entity.HasIndex(x => new { x.TenantId, x.Name }).IsUnique();
        });

        modelBuilder.Entity<RolePermission>(entity =>
        {
            entity.ToTable("role_permissions");
            entity.HasKey(x => new { x.RoleId, x.Permission });
            entity.Property(x => x.Permission).HasConversion<string>().HasMaxLength(80).IsRequired();
            entity.HasOne<Role>().WithMany().HasForeignKey(x => x.RoleId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<User>(entity =>
        {
            entity.Property(x => x.DisplayName).HasMaxLength(160).IsRequired();
            entity.Property(x => x.Email).HasMaxLength(240);
            entity.Property(x => x.Username).HasMaxLength(32);
            entity.Property(x => x.PasswordHash).HasMaxLength(500).IsRequired();
            entity.HasIndex(x => new { x.TenantId, x.Email }).IsUnique();
            entity.HasIndex(x => x.Username).IsUnique();
        });

        modelBuilder.Entity<PasswordResetToken>(entity =>
        {
            entity.Property(x => x.TokenHash).HasMaxLength(64).IsRequired();
            entity.HasIndex(x => x.TokenHash).IsUnique();
            entity.HasIndex(x => new { x.TenantId, x.UserId, x.ExpiresAtUtc });
            entity.HasOne<User>().WithMany().HasForeignKey(x => new { x.TenantId, x.UserId })
                .HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<UserRole>(entity =>
        {
            entity.ToTable("user_roles");
            entity.HasKey(x => new { x.UserId, x.RoleId });
            entity.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            entity.HasOne<Role>().WithMany().HasForeignKey(x => x.RoleId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<Category>(entity =>
        {
            entity.Property(x => x.Name).HasMaxLength(160).IsRequired();
            entity.HasIndex(x => new { x.TenantId, x.Name });
            entity.HasOne<Category>().WithMany().HasForeignKey(x => new { x.TenantId, x.ParentCategoryId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<TaxCategory>(entity =>
        {
            entity.Property(x => x.Name).HasMaxLength(120).IsRequired();
            entity.Property(x => x.CountryCode).HasMaxLength(2).IsRequired();
            entity.Property(x => x.Rate).HasPrecision(9, 6);
            entity.Property(x => x.TaxBehavior).HasConversion<string>().HasMaxLength(32).IsRequired();
        });

        modelBuilder.Entity<Product>(entity =>
        {
            entity.Property(x => x.Name).HasMaxLength(240).IsRequired();
            entity.Property(x => x.Sku).HasMaxLength(80).IsRequired();
            entity.Property(x => x.Barcode).HasMaxLength(80);
            entity.Property(x => x.HsnSac).HasMaxLength(16);
            entity.Property(x => x.UnitOfMeasure).HasMaxLength(24).IsRequired();
            entity.Property(x => x.PriceAmount).HasPrecision(18, 2);
            entity.Property(x => x.Brand).HasMaxLength(160).IsRequired();
            entity.Property(x => x.Size).HasMaxLength(100).IsRequired();
            entity.Property(x => x.ItemType).HasMaxLength(100).IsRequired();
            entity.Property(x => x.Description).HasMaxLength(500).IsRequired();
            entity.Property(x => x.BuyingPriceAmount).HasPrecision(18, 2);
            entity.Property(x => x.UnitMultiple).HasPrecision(18, 3);
            entity.Property(x => x.Currency).HasMaxLength(3).IsRequired();
            entity.HasIndex(x => new { x.TenantId, x.Sku }).IsUnique();
            entity.HasIndex(x => new { x.TenantId, x.Barcode }).IsUnique();
            entity.HasIndex(x => new { x.TenantId, x.Name, x.Sku });
            entity.HasOne<Category>().WithMany().HasForeignKey(x => new { x.TenantId, x.CategoryId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
            entity.HasOne<TaxCategory>().WithMany().HasForeignKey(x => new { x.TenantId, x.TaxCategoryId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<Customer>(entity =>
        {
            entity.Property(x => x.DisplayName).HasMaxLength(180).IsRequired();
            entity.Property(x => x.BusinessName).HasMaxLength(180).IsRequired();
            entity.Property(x => x.Address).HasMaxLength(500).IsRequired();
            entity.Property(x => x.Phone).HasMaxLength(32);
            entity.Property(x => x.Email).HasMaxLength(240);
            entity.Property(x => x.Gstin).HasMaxLength(15);
            entity.Property(x => x.StateCode).HasMaxLength(8);
            entity.Property(x => x.CreditLimit).HasPrecision(18, 2);
            entity.Property(x => x.IsActive).HasDefaultValue(true);
            entity.HasIndex(x => new { x.TenantId, x.Phone });
        });

        ConfigureTenantEntity<Supplier>(modelBuilder, "suppliers");
        modelBuilder.Entity<Supplier>(entity =>
        {
            entity.Property(x => x.Name).HasMaxLength(180).IsRequired();
            entity.Property(x => x.CompanyName).HasMaxLength(180).IsRequired();
            entity.Property(x => x.Address).HasMaxLength(500).IsRequired();
            entity.Property(x => x.Phone).HasMaxLength(32);
            entity.Property(x => x.OpeningBalance).HasPrecision(18, 2);
            entity.Property(x => x.IsActive).HasDefaultValue(true);
            entity.HasIndex(x => new { x.TenantId, x.Name });
        });

        modelBuilder.Entity<Sale>(entity =>
        {
            entity.Property(x => x.ReceiptJson).HasColumnType("jsonb");
            entity.Property(x => x.InvoiceNumber).HasMaxLength(80).IsRequired();
            entity.Property(x => x.Status).HasConversion<string>().HasMaxLength(32).IsRequired();
            entity.Property(x => x.Currency).HasMaxLength(3).IsRequired();
            entity.Property(x => x.SyncStatus).HasConversion<string>().HasMaxLength(32).IsRequired();
            entity.Property(x => x.Subtotal).HasPrecision(18, 2);
            entity.Property(x => x.DiscountTotal).HasPrecision(18, 2);
            entity.Property(x => x.TaxTotal).HasPrecision(18, 2);
            entity.Property(x => x.GrandTotal).HasPrecision(18, 2);
            entity.HasIndex(x => new { x.TenantId, x.TerminalId, x.ClientGeneratedId }).IsUnique();
            entity.HasIndex(x => new { x.TenantId, x.LocationId, x.InvoiceNumber }).IsUnique();
            entity.HasIndex(x => new { x.TenantId, x.LocationId, x.CompletedAtUtc });
            entity.HasIndex(x => new { x.TenantId, x.Status, x.CompletedAtUtc });
            entity.HasOne<Location>().WithMany().HasForeignKey(x => new { x.TenantId, x.LocationId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
            entity.HasOne<Terminal>().WithMany().HasForeignKey(x => new { x.TenantId, x.TerminalId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
            entity.HasOne<Customer>().WithMany().HasForeignKey(x => new { x.TenantId, x.CustomerId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<SaleLine>(entity =>
        {
            entity.Property(x => x.HsnSacSnapshot).HasMaxLength(16);
            entity.Property(x => x.PackageQuantity).HasPrecision(18, 3);
            entity.Property(x => x.PackageFactor).HasPrecision(18, 3);
            entity.Property(x => x.ProductNameSnapshot).HasMaxLength(240).IsRequired();
            entity.Property(x => x.SkuSnapshot).HasMaxLength(80).IsRequired();
            entity.Property(x => x.BarcodeSnapshot).HasMaxLength(80);
            entity.Property(x => x.Quantity).HasPrecision(18, 3);
            entity.Property(x => x.UnitPrice).HasPrecision(18, 2);
            entity.Property(x => x.DiscountAmount).HasPrecision(18, 2);
            entity.Property(x => x.TaxableAmount).HasPrecision(18, 2);
            entity.Property(x => x.TaxRate).HasPrecision(9, 6);
            entity.Property(x => x.TaxAmount).HasPrecision(18, 2);
            entity.Property(x => x.CgstAmount).HasPrecision(18, 2);
            entity.Property(x => x.SgstAmount).HasPrecision(18, 2);
            entity.Property(x => x.IgstAmount).HasPrecision(18, 2);
            entity.Property(x => x.LineTotal).HasPrecision(18, 2);
            entity.HasIndex(x => new { x.TenantId, x.SaleId });
            entity.HasOne<Sale>().WithMany().HasForeignKey(x => new { x.TenantId, x.SaleId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Cascade);
            entity.HasOne<Product>().WithMany().HasForeignKey(x => new { x.TenantId, x.ProductId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<Payment>(entity =>
        {
            entity.Property(x => x.Method).HasConversion<string>().HasMaxLength(32).IsRequired();
            entity.Property(x => x.Amount).HasPrecision(18, 2);
            entity.Property(x => x.AmountDue).HasPrecision(18, 2);
            entity.Property(x => x.AmountTendered).HasPrecision(18, 2);
            entity.Property(x => x.ChangeDue).HasPrecision(18, 2);
            entity.Property(x => x.Currency).HasMaxLength(3).IsRequired();
            entity.Property(x => x.Status).HasConversion<string>().HasMaxLength(32).IsRequired();
            entity.Property(x => x.Provider).HasMaxLength(80);
            entity.Property(x => x.Reference).HasMaxLength(160);
            entity.HasOne<Sale>().WithMany().HasForeignKey(x => new { x.TenantId, x.SaleId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<CustomerAccountEntry>(e =>
        {
            e.Property(x => x.Kind).HasMaxLength(24).IsRequired(); e.Property(x => x.Amount).HasPrecision(18, 2); e.Property(x => x.Reference).HasMaxLength(160);
            e.HasIndex(x => new { x.TenantId, x.ClientGeneratedId }).IsUnique();
            e.HasIndex(x => new { x.TenantId, x.CustomerId, x.OccurredAtUtc });
            e.HasOne<Customer>().WithMany().HasForeignKey(x => new { x.TenantId, x.CustomerId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
            e.HasOne<Sale>().WithMany().HasForeignKey(x => new { x.TenantId, x.SaleId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
        });
        modelBuilder.Entity<SupplierPayment>(e =>
        {
            e.Property(x => x.SupplierName).HasMaxLength(160).IsRequired(); e.Property(x => x.Amount).HasPrecision(18, 2); e.Property(x => x.Method).HasMaxLength(24).IsRequired(); e.Property(x => x.Reference).HasMaxLength(160);
            e.HasIndex(x => new { x.TenantId, x.ClientGeneratedId }).IsUnique();
            e.HasIndex(x => new { x.TenantId, x.SupplierName, x.PaidAtUtc });
            e.HasOne<PurchaseReceipt>().WithMany().HasForeignKey(x => new { x.TenantId, x.PurchaseReceiptId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<InventoryTransaction>(entity =>
        {
            entity.Property(x => x.Type).HasConversion<string>().HasMaxLength(48).IsRequired();
            entity.Property(x => x.QuantityDelta).HasPrecision(18, 3);
            entity.Property(x => x.UnitCost).HasPrecision(18, 2);
            entity.Property(x => x.SourceDocumentType).HasMaxLength(80);
            entity.HasIndex(x => new { x.TenantId, x.WarehouseId, x.ProductId });
            entity.HasIndex(x => new { x.TenantId, x.SourceDocumentType, x.SourceDocumentId });
            entity.HasOne<Location>().WithMany().HasForeignKey(x => new { x.TenantId, x.LocationId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
            entity.HasOne<Warehouse>().WithMany().HasForeignKey(x => new { x.TenantId, x.WarehouseId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
            entity.HasOne<Product>().WithMany().HasForeignKey(x => new { x.TenantId, x.ProductId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
        });

        modelBuilder.Entity<AuditLog>(entity =>
        {
            entity.Property(x => x.Action).HasMaxLength(120).IsRequired();
            entity.Property(x => x.EntityName).HasMaxLength(120).IsRequired();
            entity.Property(x => x.BeforeJson).HasColumnType("jsonb");
            entity.Property(x => x.AfterJson).HasColumnType("jsonb");
            entity.HasIndex(x => new { x.TenantId, x.EntityName, x.EntityId });
            entity.HasIndex(x => new { x.TenantId, x.OccurredAtUtc, x.Id });
        });

        modelBuilder.Entity<OutboxEvent>(entity =>
        {
            entity.Property(x => x.EventType).HasMaxLength(160).IsRequired();
            entity.Property(x => x.PayloadJson).HasColumnType("jsonb");
            entity.HasIndex(x => new { x.ProcessedAtUtc, x.OccurredAtUtc });
        });

        modelBuilder.Entity<InvoiceSequence>(entity =>
        {
            entity.ToTable("invoice_sequences");
            entity.HasKey(x => x.Id);
            entity.Property(x => x.FinancialPeriod).HasMaxLength(16).IsRequired();
            entity.Property(x => x.Prefix).HasMaxLength(40).IsRequired();
            entity.Property(x => x.xmin).IsRowVersion();
            entity.HasIndex(x => new { x.TenantId, x.LocationId, x.FinancialPeriod, x.Prefix }).IsUnique();
            entity.HasOne<Location>().WithMany().HasForeignKey(x => new { x.TenantId, x.LocationId }).HasPrincipalKey(x => new { x.TenantId, x.Id }).OnDelete(DeleteBehavior.Restrict);
        });
    }

    public override int SaveChanges()
    {
        ValidateUserRoleTenants();
        TouchEntities();
        return base.SaveChanges();
    }

    public override Task<int> SaveChangesAsync(CancellationToken cancellationToken = default)
    {
        ValidateUserRoleTenants();
        TouchEntities();
        return base.SaveChangesAsync(cancellationToken);
    }

    private static void ConfigureTenantEntity<TEntity>(ModelBuilder modelBuilder, string tableName)
        where TEntity : TenantEntity
    {
        modelBuilder.Entity<TEntity>(entity =>
        {
            entity.ToTable(tableName);
            entity.HasKey(x => x.Id);
            entity.HasIndex(x => x.TenantId);
            entity.HasAlternateKey(x => new { x.TenantId, x.Id });
            entity.Property(x => x.Version).IsConcurrencyToken();
            entity.HasOne<Tenant>().WithMany().HasForeignKey(x => x.TenantId).OnDelete(DeleteBehavior.Restrict);
        });
    }

    private void ValidateUserRoleTenants()
    {
        foreach (var entry in ChangeTracker.Entries<UserRole>().Where(e => e.State is EntityState.Added or EntityState.Modified).ToArray())
        {
            var user = Users.Find(entry.Entity.UserId);
            var role = Roles.Find(entry.Entity.RoleId);
            if (user is null || role is null || user.TenantId != role.TenantId)
                throw new InvalidOperationException("A user and role must belong to the same tenant.");
        }
    }

    private void TouchEntities()
    {
        var now = DateTimeOffset.UtcNow;
        foreach (var entry in ChangeTracker.Entries<TenantEntity>())
        {
            if (entry.State == EntityState.Added)
            {
                entry.Property(x => x.CreatedAtUtc).CurrentValue = now;
                entry.Property(x => x.UpdatedAtUtc).CurrentValue = now;
            }
            else if (entry.State == EntityState.Modified)
            {
                entry.Property(x => x.UpdatedAtUtc).CurrentValue = now;
                entry.Property(x => x.Version).CurrentValue += 1;
            }
        }
    }
}
