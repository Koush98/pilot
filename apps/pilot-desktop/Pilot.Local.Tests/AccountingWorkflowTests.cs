using Pilot.Local;
using Microsoft.Data.Sqlite;
using Xunit;

namespace Pilot.Local.Tests;

public sealed class AccountingWorkflowTests
{
    [Fact]
    public void Sales_purchases_receipts_supplier_payments_and_expenses_post_balanced_entries()
    {
        var directory = Path.Combine(Path.GetTempPath(), "pilot-accounting-" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(directory);
        try
        {
            var catalog = new LocalCatalog(Path.Combine(directory, "data.db")); catalog.Initialize();
            catalog.Add("Switch", "SW1", 100, 60); var item = Assert.Single(catalog.List());
            var contacts = new Contacts(catalog); contacts.Save(ContactKind.Supplier, null, "Supplier", null, null, null); var supplier = Assert.Single(contacts.List(ContactKind.Supplier));
            contacts.Save(ContactKind.Customer, null, "Customer", null, null, null); var customer = Assert.Single(contacts.List(ContactKind.Customer));
            var stock = new StockService(catalog); stock.Opening(item.Id, 10);
            var purchaseId = stock.Purchase(Guid.NewGuid(), supplier.Id, "INV-1", new(2026, 12, 1), [new(item.Id, 2, 60)]);
            new SupplierAccounts(catalog).RecordPayment(Guid.NewGuid(), supplier.Id, purchaseId, 30, "bank");
            var saleId = new SalesService(catalog).Complete(Guid.NewGuid(), customer.Id, customer.Name, [new(item.Id, 1, 100)], 40, "cash");
            new SalesService(catalog).RecordPayment(Guid.NewGuid(), saleId, 10, "upi");
            new AccountingService(catalog).RecordExpense(Guid.NewGuid(), "Shop electricity", 5, "cash");

            var accounting = new AccountingService(catalog); var balance = accounting.TrialBalance(); var journal = accounting.RecentJournal();
            Assert.NotEmpty(journal); Assert.All(journal, entry => Assert.Equal(entry.DebitsPaise, entry.CreditsPaise));
            Assert.Equal(balance.Sum(x => x.DebitBalancePaise), balance.Sum(x => x.CreditBalancePaise));
            Assert.Contains(balance, x => x.Code == "4000" && x.CreditBalancePaise == 10000);
            Assert.Contains(balance, x => x.Code == "5000" && x.DebitBalancePaise == 500);
            using var db = new SqliteConnection($"Data Source={Path.Combine(directory, "data.db")};Pooling=False"); db.Open();
            using var mutation = db.CreateCommand(); mutation.CommandText = "UPDATE journal_lines SET debit_paise=debit_paise+1 WHERE id=(SELECT MIN(id) FROM journal_lines)";
            Assert.Throws<SqliteException>(() => mutation.ExecuteNonQuery());
        }
        finally { Directory.Delete(directory, recursive: true); }
    }

    [Fact]
    public void Version_nine_transactions_are_backfilled_when_accounting_tables_are_added()
    {
        var directory = Path.Combine(Path.GetTempPath(), "pilot-ledger-migration-" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(directory);
        try
        {
            var path = Path.Combine(directory, "data.db"); var catalog = new LocalCatalog(path); catalog.Initialize();
            catalog.Add("Lamp", "L1", 118, 60); var item = Assert.Single(catalog.List()); var contacts = new Contacts(catalog);
            contacts.Save(ContactKind.Supplier, null, "Vendor", null, null, null); var supplier = Assert.Single(contacts.List(ContactKind.Supplier));
            contacts.Save(ContactKind.Customer, null, "Buyer", null, null, null); var customer = Assert.Single(contacts.List(ContactKind.Customer));
            new StockService(catalog).Opening(item.Id, 10);
            var purchaseId = new StockService(catalog).Purchase(Guid.NewGuid(), supplier.Id, "PI-1", new(2026, 12, 1), [new(item.Id, 2, 60)]);
            new SupplierAccounts(catalog).RecordPayment(Guid.NewGuid(), supplier.Id, purchaseId, 20, "cash");
            var saleId = new SalesService(catalog).Complete(Guid.NewGuid(), customer.Id, customer.Name, [new(item.Id, 1, 118)], 50, "upi");
            new SalesService(catalog).RecordPayment(Guid.NewGuid(), saleId, 10, "cash");
            using (var db = new SqliteConnection($"Data Source={path};Pooling=False"))
            {
                db.Open(); using var cmd = db.CreateCommand();
                cmd.CommandText = "ALTER TABLE sale_items DROP COLUMN cost_paise; ALTER TABLE stock_movements DROP COLUMN value_delta_paise; ALTER TABLE purchase_items DROP COLUMN hsn_code_snapshot; ALTER TABLE purchase_items DROP COLUMN tax_rate_basis_points; ALTER TABLE purchase_items DROP COLUMN price_includes_tax; ALTER TABLE purchase_items DROP COLUMN taxable_paise; ALTER TABLE purchase_items DROP COLUMN tax_paise; ALTER TABLE purchase_items DROP COLUMN cgst_paise; ALTER TABLE purchase_items DROP COLUMN sgst_paise; ALTER TABLE purchase_items DROP COLUMN igst_paise; ALTER TABLE purchases DROP COLUMN buyer_gstin_snapshot; ALTER TABLE purchases DROP COLUMN supplier_gstin_snapshot; ALTER TABLE purchases DROP COLUMN place_of_supply_code; DROP TABLE journal_lines; DROP TABLE journal_entries; DROP TABLE accounts; PRAGMA user_version=9;"; cmd.ExecuteNonQuery();
            }
            var migrated = new LocalCatalog(path); migrated.Initialize(); var accounting = new AccountingService(migrated); var entries = accounting.RecentJournal(); var balance = accounting.TrialBalance();
            Assert.Equal(7, entries.Count); Assert.All(entries, entry => Assert.Equal(entry.DebitsPaise, entry.CreditsPaise));
            Assert.Equal(balance.Sum(x => x.DebitBalancePaise), balance.Sum(x => x.CreditBalancePaise));
        }
        finally { Directory.Delete(directory, recursive: true); }
    }

    [Fact]
    public void Opening_stock_and_purchase_input_gst_flow_through_inventory_valuation_and_statements()
    {
        var directory = Path.Combine(Path.GetTempPath(), "pilot-valuation-" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(directory);
        try
        {
            var catalog = new LocalCatalog(Path.Combine(directory, "data.db")); catalog.Initialize();
            new ShopSettingsService(catalog).Save("Test Shop", "Address", "123", "19ABCDE1234F1Z5", true);
            catalog.Save(null, "Cable", "C1", 100, 60, "", "Wire", "", "", "meter", "", "8544", "", "", "Electrical", "Wire", 1800, false);
            var item = Assert.Single(catalog.List()); var contacts = new Contacts(catalog);
            contacts.Save(ContactKind.Supplier, null, "Vendor", null, null, "27ABCDE1234F1Z5"); var supplier = Assert.Single(contacts.List(ContactKind.Supplier));
            new StockService(catalog).Opening(item.Id, 2);
            new StockService(catalog).Purchase(Guid.NewGuid(), supplier.Id, "PI-GST", new(2026, 12, 1), [new(item.Id, 2, 100, 1800, false, true)]);
            new SalesService(catalog).Complete(Guid.NewGuid(), null, null, [new(item.Id, 1, 100)], 118, "cash", "19");
            var accounting = new AccountingService(catalog); var pnl = accounting.ProfitAndLossFor(); var sheet = accounting.BalanceSheetAsOf();
            Assert.Equal(10000, pnl.SalesPaise); Assert.Equal(8000, pnl.CostOfGoodsSoldPaise); Assert.Equal(2000, pnl.NetProfitPaise);
            Assert.True(sheet.IsBalanced); Assert.Equal(39400, sheet.AssetsPaise); Assert.Equal(25400, sheet.LiabilitiesPaise); Assert.Equal(14000, sheet.EquityPaise);
            using var db = new SqliteConnection($"Data Source={Path.Combine(directory, "data.db")};Pooling=False"); db.Open();
            using var tax = db.CreateCommand(); tax.CommandText = "SELECT taxable_paise,tax_paise,cgst_paise,sgst_paise,igst_paise FROM purchase_items";
            using var row = tax.ExecuteReader(); Assert.True(row.Read()); Assert.Equal(20000, row.GetInt64(0)); Assert.Equal(3600, row.GetInt64(1)); Assert.Equal(0, row.GetInt64(2)); Assert.Equal(0, row.GetInt64(3)); Assert.Equal(3600, row.GetInt64(4));
        }
        finally { Directory.Delete(directory, recursive: true); }
    }

    [Fact]
    public void Tax_inclusive_purchase_without_claimed_credit_keeps_tax_in_inventory_cost()
    {
        var directory = Path.Combine(Path.GetTempPath(), "pilot-purchase-tax-" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(directory);
        try
        {
            var path = Path.Combine(directory, "data.db"); var catalog = new LocalCatalog(path); catalog.Initialize();
            new ShopSettingsService(catalog).Save("Test Shop", "Address", "123", "19ABCDE1234F1Z5", true);
            catalog.Add("Breaker", "B1", 200, 100); var item = Assert.Single(catalog.List());
            var contacts = new Contacts(catalog); contacts.Save(ContactKind.Supplier, null, "Vendor", null, null, "19ABCDE1234F1Z5");
            var supplier = Assert.Single(contacts.List(ContactKind.Supplier));
            new StockService(catalog).Purchase(Guid.NewGuid(), supplier.Id, "PI-INCL", new(2026, 12, 2), [new(item.Id, 1, 118, 1800, true, false)]);

            using var db = new SqliteConnection($"Data Source={path};Pooling=False"); db.Open();
            using var line = db.CreateCommand(); line.CommandText = "SELECT taxable_paise,tax_paise,cgst_paise,sgst_paise,igst_paise FROM purchase_items";
            using var row = line.ExecuteReader(); Assert.True(row.Read());
            Assert.Equal(10000, row.GetInt64(0)); Assert.Equal(1800, row.GetInt64(1));
            Assert.Equal(900, row.GetInt64(2)); Assert.Equal(900, row.GetInt64(3)); Assert.Equal(0, row.GetInt64(4));
            using var movement = db.CreateCommand(); movement.CommandText = "SELECT value_delta_paise FROM stock_movements";
            Assert.Equal(11800, Convert.ToInt64(movement.ExecuteScalar(), System.Globalization.CultureInfo.InvariantCulture));
            var accounting = new AccountingService(catalog); Assert.True(accounting.BalanceSheetAsOf().IsBalanced);
        }
        finally { Directory.Delete(directory, recursive: true); }
    }
}
