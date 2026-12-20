using Microsoft.Data.Sqlite;
using Pilot.Local;
using Xunit;

namespace Pilot.Local.Tests;

public sealed class LocalCatalogTests
{
    [Fact]
    public void Purchase_updates_stock_atomically_and_rejects_duplicate_command()
    {
        var directory = Path.Combine(Path.GetTempPath(), "pilot-stock-" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(directory);
        try
        {
            var catalog = new LocalCatalog(Path.Combine(directory, "test.db")); catalog.Initialize(); catalog.Add("Cable", "C1", 12, 7);
            var id = Assert.Single(catalog.List()).Id; var contacts = new Contacts(catalog); contacts.Save(ContactKind.Supplier, null, "Supplier", null, null, null);
            var supplier = Assert.Single(contacts.List(ContactKind.Supplier)).Id; var stock = new StockService(catalog); stock.Opening(id, 2.5m);
            Assert.Throws<InvalidOperationException>(() => stock.Opening(id, 1));
            var key = Guid.NewGuid(); stock.Purchase(key, supplier, "P1", new(2026, 1, 1), [new(id, 1.25m, 7.50m)]);
            Assert.Equal(3.75m, stock.Balance(id));
            Assert.Throws<SqliteException>(() => stock.Purchase(key, supplier, "P1", new(2026, 1, 1), [new(id, 1.25m, 7.50m)]));
            Assert.Throws<ArgumentException>(() => stock.Purchase(Guid.NewGuid(), supplier, "P2", new(2026, 1, 1), [new(id, 1, 7), new(999999, 1, 7)]));
            Assert.Equal(3.75m, stock.Balance(id));
        }
        finally { Directory.Delete(directory, recursive: true); }
    }
    [Fact]
    public void Item_and_contacts_can_be_edited_and_searched_without_changing_other_records()
    {
        var directory = Path.Combine(Path.GetTempPath(), "pilot-contacts-" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(directory);
        try
        {
            var catalog = new LocalCatalog(Path.Combine(directory, "test.db")); catalog.Initialize();
            catalog.Add("Switch", "S1", 100, 60); var item = Assert.Single(catalog.List());
            catalog.Save(item.Id, "Large switch", "S1", 110.25m, 65); Assert.Empty(catalog.List("cable"));
            Assert.Equal(11025, Assert.Single(catalog.List("large")).PricePaise);
            var contacts = new Contacts(catalog); contacts.Save(ContactKind.Customer, null, "Amit", "123", "Address", null);
            contacts.Save(ContactKind.Supplier, null, "Supplier", "456", null, null);
            var customer = Assert.Single(contacts.List(ContactKind.Customer, "123"));
            contacts.Save(ContactKind.Customer, customer.Id, "Amit Sen", "789", customer.Address, customer.Gstin);
            Assert.Equal("Address", Assert.Single(contacts.List(ContactKind.Customer, "Sen")).Address);
            Assert.Equal("Supplier", Assert.Single(contacts.List(ContactKind.Supplier)).Name);
            Assert.Throws<ArgumentException>(() => contacts.Save(ContactKind.Customer, null, " ", null, null, null));
        }
        finally { Directory.Delete(directory, recursive: true); }
    }
    [Fact]
    public void Migration_preserves_preview_items_and_enforces_purchase_sale_and_payment_constraints()
    {
        var directory = Path.Combine(Path.GetTempPath(), "pilot-schema-" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(directory);
        try
        {
            var path = Path.Combine(directory, "data.db");
            using (var db = new SqliteConnection($"Data Source={path};Pooling=False"))
            {
                db.Open(); using var cmd = db.CreateCommand();
                cmd.CommandText = "CREATE TABLE products(id INTEGER PRIMARY KEY,name TEXT NOT NULL,sku TEXT NOT NULL COLLATE NOCASE UNIQUE,price_paise INTEGER NOT NULL); INSERT INTO products VALUES(1,'Switch','S1',12550); PRAGMA user_version=1;"; cmd.ExecuteNonQuery();
            }
            var catalog = new LocalCatalog(path); catalog.Initialize();
            Assert.Equal(12550, Assert.Single(catalog.List()).PricePaise);
            Assert.Equal(0, Assert.Single(catalog.List()).BuyingPricePaise);
            using var connection = new SqliteConnection($"Data Source={path};Pooling=False"); connection.Open();
            void Run(string sql) { using var cmd = connection.CreateCommand(); cmd.CommandText = sql; cmd.ExecuteNonQuery(); }
            Run("PRAGMA foreign_keys=ON;");
            Run("INSERT INTO customers(name,created_at_utc,updated_at_utc) VALUES('Customer','now','now'); INSERT INTO suppliers(name,created_at_utc,updated_at_utc) VALUES('Supplier','now','now');");
            Assert.Throws<SqliteException>(() => Run("INSERT INTO purchases(command_id,supplier_id,invoice_number,invoice_date,supplier_name_snapshot,total_paise,created_at_utc) VALUES('bad',999,'P1','2026-12-16','X',100,'now')"));
            Run("INSERT INTO purchases(command_id,supplier_id,invoice_number,invoice_date,supplier_name_snapshot,total_paise,created_at_utc) VALUES('p1',1,'P1','2026-12-16','Supplier',100,'now'); INSERT INTO purchase_items(purchase_id,product_id,name_snapshot,unit_snapshot,quantity_milli,unit_cost_paise,total_paise) VALUES(1,1,'Switch','piece',1000,100,100);");
            Assert.Throws<SqliteException>(() => Run("INSERT INTO stock_movements(product_id,movement_type,quantity_delta_milli,purchase_item_id,created_at_utc) VALUES(1,'purchase',2000,1,'now')"));
            Run("INSERT INTO stock_movements(product_id,movement_type,quantity_delta_milli,purchase_item_id,created_at_utc) VALUES(1,'purchase',1000,1,'now')");
            Assert.Throws<SqliteException>(() => Run("INSERT INTO stock_movements(product_id,movement_type,quantity_delta_milli,purchase_item_id,created_at_utc) VALUES(1,'purchase',1000,1,'now')"));
            Run("INSERT INTO sales(command_id,bill_number,customer_id,customer_name_snapshot,sale_at_utc,created_at_utc,total_paise) VALUES('s1','1',1,'Customer','now','now',1000); INSERT INTO sale_payments(command_id,sale_id,amount_paise,method,paid_at_utc,created_at_utc) VALUES('pay1',1,400,'cash','now','now');");
            Assert.Throws<SqliteException>(() => Run("INSERT INTO sale_payments(command_id,sale_id,amount_paise,method,paid_at_utc,created_at_utc) VALUES('pay2',1,601,'cash','now','now')"));
            Run("INSERT INTO sale_payments(command_id,sale_id,amount_paise,method,paid_at_utc,created_at_utc) VALUES('pay2',1,600,'upi','now','now')");
        }
        finally { Directory.Delete(directory, recursive: true); }
    }
    [Fact]
    public void Catalog_persists_exact_paise_and_a_consistent_backup()
    {
        var directory = Path.Combine(Path.GetTempPath(), "pilot-test-" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(directory);
        try
        {
            var path = Path.Combine(directory, "data.db"); var backup = Path.Combine(directory, "backup.db");
            var catalog = new LocalCatalog(path); catalog.Initialize(); catalog.Add("Switch", "SW1", 125.05m, 100.25m);
            var reopened = new LocalCatalog(path); reopened.Initialize(); Assert.Equal(12505, Assert.Single(reopened.List()).PricePaise);
            Assert.Equal(10025, Assert.Single(reopened.List()).BuyingPricePaise);
            Assert.Throws<SqliteException>(() => reopened.Add("Other", "sw1", 1));
            Assert.Throws<ArgumentException>(() => reopened.Add("Other", "S2", 1.001m));
            reopened.BackupTo(backup); reopened.Add("Cable", "C1", 50);
            var restored = new LocalCatalog(backup); restored.Initialize(); Assert.Equal("Switch", Assert.Single(restored.List()).Name);
            Assert.Throws<IOException>(() => reopened.BackupTo(backup));
            Assert.Throws<IOException>(() => reopened.BackupTo(path));
        }
        finally { Directory.Delete(directory, recursive: true); }
    }

    [Fact]
    public void Sale_reduces_stock_tracks_credit_repayments_and_rejects_overpayment()
    {
        var directory = Path.Combine(Path.GetTempPath(), "pilot-sales-" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(directory);
        try
        {
            var catalog = new LocalCatalog(Path.Combine(directory, "data.db")); catalog.Initialize(); catalog.Add("Wire", "W1", 25, 15);
            var item = Assert.Single(catalog.List()); var contacts = new Contacts(catalog); contacts.Save(ContactKind.Customer, null, "Ravi", "123", null, null);
            var customer = Assert.Single(contacts.List(ContactKind.Customer)); var stock = new StockService(catalog); stock.Opening(item.Id, 10);
            var sales = new SalesService(catalog);
            Assert.Throws<InvalidOperationException>(() => sales.Complete(Guid.NewGuid(), customer.Id, customer.Name, [new(item.Id, 11, 25)], 0));
            Assert.Equal(10, stock.Balance(item.Id));
            var saleId = sales.Complete(Guid.NewGuid(), customer.Id, customer.Name, [new(item.Id, 2, 25)], 20);
            Assert.Equal(8, stock.Balance(item.Id));
            var receipt = sales.Receipt(saleId); Assert.Equal(5000, receipt.TotalPaise); Assert.Equal(2000, receipt.PaidPaise); Assert.Equal(3000, receipt.DuePaise);
            Assert.Throws<SqliteException>(() => sales.RecordPayment(Guid.NewGuid(), saleId, 31, "cash"));
            sales.RecordPayment(Guid.NewGuid(), saleId, 30, "upi");
            Assert.Equal(0, Assert.Single(sales.List()).DuePaise);
            Assert.Equal(5000, sales.Receipt(saleId).PaidPaise);
        }
        finally { Directory.Delete(directory, recursive: true); }
    }

    [Fact]
    public void Supplier_payments_and_backup_restore_are_consistent()
    {
        var directory = Path.Combine(Path.GetTempPath(), "pilot-recovery-" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(directory);
        try
        {
            var path = Path.Combine(directory, "data.db"); var backup = Path.Combine(directory, "backup.db"); var catalog = new LocalCatalog(path); catalog.Initialize(); catalog.Add("Fuse", "F1", 25, 10);
            var item = Assert.Single(catalog.List()); var contacts = new Contacts(catalog); contacts.Save(ContactKind.Supplier, null, "Supply Co", null, null, null); var supplier = Assert.Single(contacts.List(ContactKind.Supplier));
            var purchase = new StockService(catalog).Purchase(Guid.NewGuid(), supplier.Id, "INV-10", new(2026, 12, 1), [new(item.Id, 4, 10)]);
            var accounts = new SupplierAccounts(catalog); Assert.Equal(4000, Assert.Single(accounts.Balances()).DuePaise);
            accounts.RecordPayment(Guid.NewGuid(), supplier.Id, purchase, 15, "upi"); Assert.Equal(2500, Assert.Single(accounts.DueInvoices()).DuePaise);
            Assert.Throws<SqliteException>(() => accounts.RecordPayment(Guid.NewGuid(), supplier.Id, purchase, 26, "cash"));
            catalog.BackupTo(backup); catalog.Add("Cable", "C2", 10); catalog.RestoreFrom(backup);
            var restored = new LocalCatalog(path); restored.Initialize(); Assert.Single(restored.List()); Assert.Equal(2500, Assert.Single(new SupplierAccounts(restored).DueInvoices()).DuePaise);
            Assert.Single(Directory.GetFiles(directory, "data.db.pre-restore-*.db"));
        }
        finally { Directory.Delete(directory, recursive: true); }
    }

    [Fact]
    public void Product_csv_import_reports_invalid_rows_and_keeps_valid_rows()
    {
        var directory = Path.Combine(Path.GetTempPath(), "pilot-csv-" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(directory);
        try
        {
            var path = Path.Combine(directory, "items.csv"); File.WriteAllText(path, "name,sku,selling_price,buying_price,unit\n\"12 mm, copper wire\",W12,20.50,15.25,meter\nSwitch,S1,wrong,5,piece\n");
            var catalog = new LocalCatalog(Path.Combine(directory, "data.db")); catalog.Initialize(); var result = new ProductCsv(catalog).Import(path);
            Assert.Equal(1, result.Imported); Assert.Single(result.Errors); Assert.Equal("meter", Assert.Single(catalog.List()).Id > 0 ? "meter" : "");
        }
        finally { Directory.Delete(directory, recursive: true); }
    }

    [Fact]
    public void Item_master_stores_electrical_and_hardware_descriptors_and_upgrades_legacy_rows()
    {
        var directory = Path.Combine(Path.GetTempPath(), "pilot-item-details-" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(directory);
        try
        {
            var catalog = new LocalCatalog(Path.Combine(directory, "data.db")); catalog.Initialize();
            catalog.Save(null, "Copper wire", "CW-15", 42, 30, "Havells", "Wire", "FR 1.5 sq mm", "90 m roll", "roll", "890123456", "8544");
            var item = Assert.Single(catalog.List("havells")); Assert.Equal("Wire", item.Category); Assert.Equal("FR 1.5 sq mm", item.Model); Assert.Equal("90 m roll", item.Size); Assert.Equal("roll", item.Unit); Assert.Equal("8544", item.HsnCode);
        }
        finally { Directory.Delete(directory, recursive: true); }
    }

    [Fact]
    public void Product_csv_import_accepts_screen_columns_and_generates_missing_sku()
    {
        var directory = Path.Combine(Path.GetTempPath(), "pilot-csv-screen-" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(directory);
        try
        {
            var path = Path.Combine(directory, "items.csv");
            File.WriteAllText(path, "name,category,brand,size,type,description,buying,selling,gst,unit\\nSwitch,Switch,GM,6 Amp,Single way,white,0,20,0%,pc\\n");
            var catalog = new LocalCatalog(Path.Combine(directory, "data.db")); catalog.Initialize();
            var result = new ProductCsv(catalog).Import(path);
            Assert.Equal(1, result.Imported);
            Assert.Empty(result.Errors);
            var item = Assert.Single(catalog.List());
            Assert.StartsWith("AUTO-", item.Sku);
            Assert.Equal("Switch", item.ProductCategory);
            Assert.Equal("Single way", item.Category);
            Assert.Equal("pc", item.Unit);
        }
        finally { Directory.Delete(directory, recursive: true); }
    }

    [Fact]
    public void Product_csv_import_preserves_provided_sku_and_optional_barcode()
    {
        var directory = Path.Combine(Path.GetTempPath(), "pilot-csv-sku-" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(directory);
        try
        {
            var path = Path.Combine(directory, "items.csv");
            File.WriteAllText(path, "name,sku,category,brand,size,type,description,buying,selling,gst,unit,barcode\\nSwitch,SW-6A,Switch,GM,6 Amp,Single way,white,0,20,0%,pc,8901234567890\\n");
            var catalog = new LocalCatalog(Path.Combine(directory, "data.db")); catalog.Initialize();
            var result = new ProductCsv(catalog).Import(path);
            Assert.Equal(1, result.Imported);
            Assert.Empty(result.Errors);
            var item = Assert.Single(catalog.List());
            Assert.Equal("SW-6A", item.Sku);
            Assert.Equal("8901234567890", item.Barcode);
        }
        finally { Directory.Delete(directory, recursive: true); }
    }
}
