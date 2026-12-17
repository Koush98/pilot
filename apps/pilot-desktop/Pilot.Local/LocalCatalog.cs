using Microsoft.Data.Sqlite;

namespace Pilot.Local;

public sealed record LocalProduct(long Id, string Name, string Sku, long PricePaise, long BuyingPricePaise, string Brand = "", string Category = "", string Model = "", string Size = "", string Unit = "piece", string Barcode = "", string HsnCode = "", string Company = "", string Description = "", decimal AvailableQuantity = 0, string ProductCategory = "", string Subcategory = "", int TaxRateBasisPoints = 0, bool PriceIncludesTax = false)
{
    public string PriceDisplay => (PricePaise / 100m).ToString("0.00", System.Globalization.CultureInfo.InvariantCulture);
    public string BuyingPriceDisplay => (BuyingPricePaise / 100m).ToString("0.00", System.Globalization.CultureInfo.InvariantCulture);
    public string TaxRateDisplay => GstCalculator.FormatRate(TaxRateBasisPoints);
    public string PickerLabel => string.Join("  ·  ", new[] { Name, Brand, ProductCategory, Subcategory, Category, Model, Size, TaxRateBasisPoints > 0 ? $"GST {TaxRateDisplay}%{(PriceIncludesTax ? " incl." : " excl.")}" : "", AvailableQuantity > 0 ? $"Stock: {AvailableQuantity:0.###} {Unit}" : $"Out of stock · {Unit}" }.Where(x => !string.IsNullOrWhiteSpace(x)));
}

// Development schema. The activity journal is not complete financial accounting.
public sealed class LocalCatalog
{
    private readonly string path;
    public LocalCatalog(string path) => this.path = Path.GetFullPath(path);

    internal SqliteConnection Open()
    {
        var connection = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = path, Mode = SqliteOpenMode.ReadWriteCreate, Pooling = false }.ToString());
        connection.Open();
        using var cmd = connection.CreateCommand(); cmd.CommandText = "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;"; cmd.ExecuteNonQuery();
        return connection;
    }

    public void Initialize()
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        using var db = Open();
        using (var durability = db.CreateCommand()) { durability.CommandText = "PRAGMA journal_mode=WAL;"; durability.ExecuteScalar(); }
        using var version = db.CreateCommand(); version.CommandText = "PRAGMA user_version";
        var current = Convert.ToInt32(version.ExecuteScalar(), System.Globalization.CultureInfo.InvariantCulture);
        if (current > 12) throw new InvalidOperationException("This data was created by a newer Pilot version.");
        if (current == 0)
        {
            using var tx = db.BeginTransaction();
            using var cmd = db.CreateCommand(); cmd.Transaction = tx;
            cmd.CommandText = "CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 240), sku TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(sku) BETWEEN 1 AND 80), price_paise INTEGER NOT NULL CHECK(price_paise >= 0)); PRAGMA user_version=1;";
            cmd.ExecuteNonQuery(); tx.Commit();
        }
        if (current < 2)
        {
            using var tx = db.BeginTransaction(); using var cmd = db.CreateCommand(); cmd.Transaction = tx;
            cmd.CommandText = """
                ALTER TABLE products ADD COLUMN buying_price_paise INTEGER NOT NULL DEFAULT 0 CHECK(buying_price_paise >= 0);
                ALTER TABLE products ADD COLUMN unit TEXT NOT NULL DEFAULT 'piece';
                ALTER TABLE products ADD COLUMN barcode TEXT;
                ALTER TABLE products ADD COLUMN hsn_code TEXT;
                ALTER TABLE products ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1));
                ALTER TABLE products ADD COLUMN created_at_utc TEXT NOT NULL DEFAULT '';
                ALTER TABLE products ADD COLUMN updated_at_utc TEXT NOT NULL DEFAULT '';
                UPDATE products SET created_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at_utc = strftime('%Y-%m-%dT%H:%M:%fZ','now');
                CREATE UNIQUE INDEX ux_products_barcode ON products(barcode) WHERE barcode IS NOT NULL;
                CREATE TABLE shop_settings (id INTEGER PRIMARY KEY CHECK(id=1), shop_name TEXT NOT NULL CHECK(length(trim(shop_name)) BETWEEN 1 AND 160), address TEXT, phone TEXT, gstin TEXT, show_bill_payment_details INTEGER NOT NULL DEFAULT 1 CHECK(show_bill_payment_details IN (0,1)), updated_at_utc TEXT NOT NULL);
                CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 180), phone TEXT, address TEXT, gstin TEXT, is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)), created_at_utc TEXT NOT NULL, updated_at_utc TEXT NOT NULL);
                CREATE TABLE suppliers (id INTEGER PRIMARY KEY, name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 180), phone TEXT, address TEXT, gstin TEXT, is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)), created_at_utc TEXT NOT NULL, updated_at_utc TEXT NOT NULL);
                CREATE TABLE purchases (id INTEGER PRIMARY KEY, command_id TEXT NOT NULL UNIQUE, supplier_id INTEGER NOT NULL REFERENCES suppliers(id), invoice_number TEXT NOT NULL CHECK(length(trim(invoice_number)) > 0), invoice_date TEXT NOT NULL, supplier_name_snapshot TEXT NOT NULL, total_paise INTEGER NOT NULL CHECK(total_paise >= 0), notes TEXT, created_at_utc TEXT NOT NULL);
                CREATE TABLE purchase_items (id INTEGER PRIMARY KEY, purchase_id INTEGER NOT NULL REFERENCES purchases(id), product_id INTEGER NOT NULL REFERENCES products(id), name_snapshot TEXT NOT NULL, unit_snapshot TEXT NOT NULL, quantity_milli INTEGER NOT NULL CHECK(quantity_milli > 0), unit_cost_paise INTEGER NOT NULL CHECK(unit_cost_paise >= 0), total_paise INTEGER NOT NULL CHECK(total_paise >= 0));
                CREATE TABLE sales (id INTEGER PRIMARY KEY, command_id TEXT NOT NULL UNIQUE, bill_number TEXT NOT NULL UNIQUE, customer_id INTEGER REFERENCES customers(id), customer_name_snapshot TEXT, sale_at_utc TEXT NOT NULL, created_at_utc TEXT NOT NULL, total_paise INTEGER NOT NULL CHECK(total_paise >= 0), notes TEXT);
                CREATE TABLE sale_items (id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL REFERENCES sales(id), product_id INTEGER NOT NULL REFERENCES products(id), name_snapshot TEXT NOT NULL, sku_snapshot TEXT NOT NULL, unit_snapshot TEXT NOT NULL, quantity_milli INTEGER NOT NULL CHECK(quantity_milli > 0), unit_price_paise INTEGER NOT NULL CHECK(unit_price_paise >= 0), total_paise INTEGER NOT NULL CHECK(total_paise >= 0));
                CREATE TABLE sale_payments (id INTEGER PRIMARY KEY, command_id TEXT NOT NULL UNIQUE, sale_id INTEGER NOT NULL REFERENCES sales(id), amount_paise INTEGER NOT NULL CHECK(amount_paise > 0), method TEXT NOT NULL CHECK(method IN ('cash','upi','bank')), paid_at_utc TEXT NOT NULL, reference TEXT, notes TEXT, created_at_utc TEXT NOT NULL);
                CREATE TABLE stock_movements (id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id), movement_type TEXT NOT NULL CHECK(movement_type IN ('opening','purchase','sale')), quantity_delta_milli INTEGER NOT NULL CHECK(quantity_delta_milli != 0), purchase_item_id INTEGER UNIQUE REFERENCES purchase_items(id), sale_item_id INTEGER UNIQUE REFERENCES sale_items(id), created_at_utc TEXT NOT NULL, CHECK((movement_type='opening' AND purchase_item_id IS NULL AND sale_item_id IS NULL AND quantity_delta_milli > 0) OR (movement_type='purchase' AND purchase_item_id IS NOT NULL AND sale_item_id IS NULL AND quantity_delta_milli > 0) OR (movement_type='sale' AND sale_item_id IS NOT NULL AND purchase_item_id IS NULL AND quantity_delta_milli < 0)));
                CREATE TRIGGER stock_purchase_matches BEFORE INSERT ON stock_movements WHEN NEW.movement_type='purchase' AND NOT EXISTS(SELECT 1 FROM purchase_items WHERE id=NEW.purchase_item_id AND product_id=NEW.product_id AND quantity_milli=NEW.quantity_delta_milli) BEGIN SELECT RAISE(ABORT, 'Purchase stock does not match its line'); END;
                CREATE TRIGGER stock_sale_matches BEFORE INSERT ON stock_movements WHEN NEW.movement_type='sale' AND NOT EXISTS(SELECT 1 FROM sale_items WHERE id=NEW.sale_item_id AND product_id=NEW.product_id AND quantity_milli=-NEW.quantity_delta_milli) BEGIN SELECT RAISE(ABORT, 'Sale stock does not match its line'); END;
                CREATE TRIGGER payment_limit BEFORE INSERT ON sale_payments WHEN NEW.amount_paise > (SELECT total_paise - COALESCE((SELECT SUM(amount_paise) FROM sale_payments WHERE sale_id=NEW.sale_id),0) FROM sales WHERE id=NEW.sale_id) BEGIN SELECT RAISE(ABORT, 'Payment exceeds outstanding amount'); END;
                CREATE INDEX ix_stock_product ON stock_movements(product_id);
                CREATE INDEX ix_sale_customer ON sales(customer_id);
                CREATE INDEX ix_payment_sale ON sale_payments(sale_id);
                PRAGMA user_version=2;
                """;
            cmd.ExecuteNonQuery(); tx.Commit();
        }
        if (current < 3)
        {
            using var tx = db.BeginTransaction(); using var cmd = db.CreateCommand(); cmd.Transaction = tx;
            cmd.CommandText = "ALTER TABLE purchases ADD COLUMN paid_paise INTEGER NOT NULL DEFAULT 0 CHECK(paid_paise>=0); CREATE TABLE supplier_payments(id INTEGER PRIMARY KEY,command_id TEXT NOT NULL UNIQUE,supplier_id INTEGER NOT NULL REFERENCES suppliers(id),purchase_id INTEGER REFERENCES purchases(id),amount_paise INTEGER NOT NULL CHECK(amount_paise>0),method TEXT NOT NULL CHECK(method IN ('cash','upi','bank')),paid_at_utc TEXT NOT NULL,notes TEXT,created_at_utc TEXT NOT NULL); CREATE INDEX ix_supplier_payment_vendor ON supplier_payments(supplier_id); CREATE INDEX ix_supplier_payment_purchase ON supplier_payments(purchase_id); CREATE TRIGGER purchase_paid_limit BEFORE UPDATE OF paid_paise ON purchases WHEN NEW.paid_paise>NEW.total_paise BEGIN SELECT RAISE(ABORT,'Payment exceeds purchase amount'); END; CREATE TRIGGER supplier_payment_purchase_limit BEFORE INSERT ON supplier_payments WHEN NEW.purchase_id IS NOT NULL AND NEW.amount_paise>(SELECT total_paise-paid_paise FROM purchases WHERE id=NEW.purchase_id AND supplier_id=NEW.supplier_id) BEGIN SELECT RAISE(ABORT,'Payment exceeds purchase due'); END; PRAGMA user_version=3;";
            cmd.ExecuteNonQuery(); tx.Commit();
        }
        if (current < 4)
        {
            using var tx = db.BeginTransaction(); using var cmd = db.CreateCommand(); cmd.Transaction = tx;
            cmd.CommandText = "ALTER TABLE products ADD COLUMN brand TEXT NOT NULL DEFAULT ''; ALTER TABLE products ADD COLUMN category TEXT NOT NULL DEFAULT ''; ALTER TABLE products ADD COLUMN model TEXT NOT NULL DEFAULT ''; ALTER TABLE products ADD COLUMN size TEXT NOT NULL DEFAULT ''; PRAGMA user_version=4;";
            cmd.ExecuteNonQuery(); tx.Commit();
        }
        if (current < 5)
        {
            using var tx = db.BeginTransaction(); using var cmd = db.CreateCommand(); cmd.Transaction = tx;
            cmd.CommandText = "ALTER TABLE products ADD COLUMN company TEXT NOT NULL DEFAULT ''; PRAGMA user_version=5;";
            cmd.ExecuteNonQuery(); tx.Commit();
        }
        if (current < 6)
        {
            using var tx = db.BeginTransaction(); using var cmd = db.CreateCommand(); cmd.Transaction = tx;
            cmd.CommandText = "ALTER TABLE sales ADD COLUMN seller_name_snapshot TEXT NOT NULL DEFAULT ''; ALTER TABLE sales ADD COLUMN seller_address_snapshot TEXT NOT NULL DEFAULT ''; ALTER TABLE sales ADD COLUMN seller_phone_snapshot TEXT NOT NULL DEFAULT ''; ALTER TABLE sales ADD COLUMN seller_gstin_snapshot TEXT NOT NULL DEFAULT ''; ALTER TABLE sales ADD COLUMN seller_show_payments_snapshot INTEGER NOT NULL DEFAULT 1 CHECK(seller_show_payments_snapshot IN (0,1)); PRAGMA user_version=6;";
            cmd.ExecuteNonQuery(); tx.Commit();
        }
        if (current < 7)
        {
            using var tx = db.BeginTransaction(); using var cmd = db.CreateCommand(); cmd.Transaction = tx;
            cmd.CommandText = "ALTER TABLE products ADD COLUMN description TEXT NOT NULL DEFAULT ''; UPDATE products SET brand=company WHERE trim(brand)='' AND trim(company)<>''; PRAGMA user_version=7;";
            cmd.ExecuteNonQuery(); tx.Commit();
        }
        if (current < 8)
        {
            using var tx = db.BeginTransaction(); using var cmd = db.CreateCommand(); cmd.Transaction = tx;
            cmd.CommandText = "ALTER TABLE products ADD COLUMN category_name TEXT NOT NULL DEFAULT ''; ALTER TABLE products ADD COLUMN subcategory TEXT NOT NULL DEFAULT ''; PRAGMA user_version=8;";
            cmd.ExecuteNonQuery(); tx.Commit();
        }
        if (current < 9)
        {
            using var tx = db.BeginTransaction(); using var cmd = db.CreateCommand(); cmd.Transaction = tx;
            cmd.CommandText = "ALTER TABLE products ADD COLUMN tax_rate_basis_points INTEGER NOT NULL DEFAULT 0 CHECK(tax_rate_basis_points BETWEEN 0 AND 10000); ALTER TABLE products ADD COLUMN price_includes_tax INTEGER NOT NULL DEFAULT 0 CHECK(price_includes_tax IN (0,1)); ALTER TABLE sales ADD COLUMN place_of_supply_code TEXT NOT NULL DEFAULT ''; ALTER TABLE sales ADD COLUMN buyer_gstin_snapshot TEXT NOT NULL DEFAULT ''; ALTER TABLE sale_items ADD COLUMN hsn_code_snapshot TEXT NOT NULL DEFAULT ''; ALTER TABLE sale_items ADD COLUMN tax_rate_basis_points INTEGER NOT NULL DEFAULT 0 CHECK(tax_rate_basis_points BETWEEN 0 AND 10000); ALTER TABLE sale_items ADD COLUMN price_includes_tax INTEGER NOT NULL DEFAULT 0 CHECK(price_includes_tax IN (0,1)); ALTER TABLE sale_items ADD COLUMN taxable_paise INTEGER NOT NULL DEFAULT 0 CHECK(taxable_paise>=0); ALTER TABLE sale_items ADD COLUMN tax_paise INTEGER NOT NULL DEFAULT 0 CHECK(tax_paise>=0); ALTER TABLE sale_items ADD COLUMN cgst_paise INTEGER NOT NULL DEFAULT 0 CHECK(cgst_paise>=0); ALTER TABLE sale_items ADD COLUMN sgst_paise INTEGER NOT NULL DEFAULT 0 CHECK(sgst_paise>=0); ALTER TABLE sale_items ADD COLUMN igst_paise INTEGER NOT NULL DEFAULT 0 CHECK(igst_paise>=0); UPDATE sale_items SET taxable_paise=total_paise; PRAGMA user_version=9;";
            cmd.ExecuteNonQuery(); tx.Commit();
        }
        if (current < 10)
        {
            using var tx = db.BeginTransaction(); using var cmd = db.CreateCommand(); cmd.Transaction = tx;
            cmd.CommandText = """
                CREATE TABLE accounts(id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, account_type TEXT NOT NULL CHECK(account_type IN ('asset','liability','equity','income','expense')), is_system INTEGER NOT NULL DEFAULT 1 CHECK(is_system IN (0,1)), is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)));
                CREATE TABLE journal_entries(id INTEGER PRIMARY KEY, source_type TEXT NOT NULL, source_reference TEXT NOT NULL, occurred_at_utc TEXT NOT NULL, memo TEXT NOT NULL, created_at_utc TEXT NOT NULL, UNIQUE(source_type,source_reference));
                CREATE TABLE journal_lines(id INTEGER PRIMARY KEY, journal_entry_id INTEGER NOT NULL REFERENCES journal_entries(id), account_id INTEGER NOT NULL REFERENCES accounts(id), debit_paise INTEGER NOT NULL DEFAULT 0 CHECK(debit_paise>=0), credit_paise INTEGER NOT NULL DEFAULT 0 CHECK(credit_paise>=0), CHECK((debit_paise>0 AND credit_paise=0) OR (credit_paise>0 AND debit_paise=0)));
                CREATE INDEX ix_journal_entry_lines ON journal_lines(journal_entry_id,id);
                CREATE INDEX ix_journal_account_lines ON journal_lines(account_id,journal_entry_id);
                INSERT INTO accounts(code,name,account_type) VALUES ('1000','Cash','asset'),('1010','Bank and digital payments','asset'),('1100','Accounts receivable','asset'),('1200','Inventory at purchase cost','asset'),('2000','Accounts payable','liability'),('2100','Output GST payable','liability'),('3000','Opening balance equity','equity'),('4000','Sales revenue before GST','income'),('5000','Operating expenses','expense');
                INSERT INTO journal_entries(source_type,source_reference,occurred_at_utc,memo,created_at_utc) SELECT 'sale',CAST(id AS TEXT),sale_at_utc,'Sale bill '||bill_number,created_at_utc FROM sales;
                INSERT INTO journal_lines(journal_entry_id,account_id,debit_paise,credit_paise) SELECT je.id,a.id,s.total_paise,0 FROM sales s JOIN journal_entries je ON je.source_type='sale' AND je.source_reference=CAST(s.id AS TEXT) JOIN accounts a ON a.code='1100' WHERE s.total_paise>0;
                INSERT INTO journal_lines(journal_entry_id,account_id,debit_paise,credit_paise) SELECT je.id,a.id,0,COALESCE(SUM(si.taxable_paise),0) FROM sales s JOIN journal_entries je ON je.source_type='sale' AND je.source_reference=CAST(s.id AS TEXT) JOIN accounts a ON a.code='4000' JOIN sale_items si ON si.sale_id=s.id GROUP BY je.id,a.id HAVING SUM(si.taxable_paise)>0;
                INSERT INTO journal_lines(journal_entry_id,account_id,debit_paise,credit_paise) SELECT je.id,a.id,0,COALESCE(SUM(si.tax_paise),0) FROM sales s JOIN journal_entries je ON je.source_type='sale' AND je.source_reference=CAST(s.id AS TEXT) JOIN accounts a ON a.code='2100' JOIN sale_items si ON si.sale_id=s.id GROUP BY je.id,a.id HAVING SUM(si.tax_paise)>0;
                INSERT INTO journal_entries(source_type,source_reference,occurred_at_utc,memo,created_at_utc) SELECT 'purchase',CAST(id AS TEXT),invoice_date,'Supplier invoice '||invoice_number,created_at_utc FROM purchases;
                INSERT INTO journal_lines(journal_entry_id,account_id,debit_paise,credit_paise) SELECT je.id,a.id,p.total_paise,0 FROM purchases p JOIN journal_entries je ON je.source_type='purchase' AND je.source_reference=CAST(p.id AS TEXT) JOIN accounts a ON a.code='1200' WHERE p.total_paise>0;
                INSERT INTO journal_lines(journal_entry_id,account_id,debit_paise,credit_paise) SELECT je.id,a.id,0,p.total_paise FROM purchases p JOIN journal_entries je ON je.source_type='purchase' AND je.source_reference=CAST(p.id AS TEXT) JOIN accounts a ON a.code='2000' WHERE p.total_paise>0;
                INSERT INTO journal_entries(source_type,source_reference,occurred_at_utc,memo,created_at_utc) SELECT 'sale-payment',command_id,paid_at_utc,'Customer receipt',created_at_utc FROM sale_payments;
                INSERT INTO journal_lines(journal_entry_id,account_id,debit_paise,credit_paise) SELECT je.id,a.id,sp.amount_paise,0 FROM sale_payments sp JOIN journal_entries je ON je.source_type='sale-payment' AND je.source_reference=sp.command_id JOIN accounts a ON a.code=CASE WHEN sp.method='cash' THEN '1000' ELSE '1010' END;
                INSERT INTO journal_lines(journal_entry_id,account_id,debit_paise,credit_paise) SELECT je.id,a.id,0,sp.amount_paise FROM sale_payments sp JOIN journal_entries je ON je.source_type='sale-payment' AND je.source_reference=sp.command_id JOIN accounts a ON a.code='1100';
                INSERT INTO journal_entries(source_type,source_reference,occurred_at_utc,memo,created_at_utc) SELECT 'supplier-payment',command_id,paid_at_utc,'Supplier payment',created_at_utc FROM supplier_payments;
                INSERT INTO journal_lines(journal_entry_id,account_id,debit_paise,credit_paise) SELECT je.id,a.id,sm.amount_paise,0 FROM supplier_payments sm JOIN journal_entries je ON je.source_type='supplier-payment' AND je.source_reference=sm.command_id JOIN accounts a ON a.code='2000';
                INSERT INTO journal_lines(journal_entry_id,account_id,debit_paise,credit_paise) SELECT je.id,a.id,0,sm.amount_paise FROM supplier_payments sm JOIN journal_entries je ON je.source_type='supplier-payment' AND je.source_reference=sm.command_id JOIN accounts a ON a.code=CASE WHEN sm.method='cash' THEN '1000' ELSE '1010' END;
                CREATE TRIGGER journal_entries_no_update BEFORE UPDATE ON journal_entries BEGIN SELECT RAISE(ABORT,'Journal entries are immutable'); END;
                CREATE TRIGGER journal_entries_no_delete BEFORE DELETE ON journal_entries BEGIN SELECT RAISE(ABORT,'Journal entries are immutable'); END;
                CREATE TRIGGER journal_lines_no_update BEFORE UPDATE ON journal_lines BEGIN SELECT RAISE(ABORT,'Journal lines are immutable'); END;
                CREATE TRIGGER journal_lines_no_delete BEFORE DELETE ON journal_lines BEGIN SELECT RAISE(ABORT,'Journal lines are immutable'); END;
                PRAGMA user_version=10;
                """;
            cmd.ExecuteNonQuery(); tx.Commit();
        }
        if (current < 11)
        {
            using var tx = db.BeginTransaction(); using var cmd = db.CreateCommand(); cmd.Transaction = tx;
            cmd.CommandText = "ALTER TABLE stock_movements ADD COLUMN value_delta_paise INTEGER NOT NULL DEFAULT 0; ALTER TABLE sale_items ADD COLUMN cost_paise INTEGER NOT NULL DEFAULT 0 CHECK(cost_paise>=0); INSERT INTO accounts(code,name,account_type) VALUES('5100','Cost of goods sold','expense');";
            cmd.ExecuteNonQuery();
            BackfillInventoryValues(db, tx);
            using var versionUpdate = db.CreateCommand(); versionUpdate.Transaction = tx; versionUpdate.CommandText = "PRAGMA user_version=11"; versionUpdate.ExecuteNonQuery(); tx.Commit();
        }
        if (current < 12)
        {
            using var tx = db.BeginTransaction(); using var cmd = db.CreateCommand(); cmd.Transaction = tx;
            cmd.CommandText = "ALTER TABLE purchases ADD COLUMN buyer_gstin_snapshot TEXT NOT NULL DEFAULT ''; ALTER TABLE purchases ADD COLUMN supplier_gstin_snapshot TEXT NOT NULL DEFAULT ''; ALTER TABLE purchases ADD COLUMN place_of_supply_code TEXT NOT NULL DEFAULT ''; ALTER TABLE purchase_items ADD COLUMN hsn_code_snapshot TEXT NOT NULL DEFAULT ''; ALTER TABLE purchase_items ADD COLUMN tax_rate_basis_points INTEGER NOT NULL DEFAULT 0 CHECK(tax_rate_basis_points BETWEEN 0 AND 10000); ALTER TABLE purchase_items ADD COLUMN price_includes_tax INTEGER NOT NULL DEFAULT 0 CHECK(price_includes_tax IN (0,1)); ALTER TABLE purchase_items ADD COLUMN taxable_paise INTEGER NOT NULL DEFAULT 0 CHECK(taxable_paise>=0); ALTER TABLE purchase_items ADD COLUMN tax_paise INTEGER NOT NULL DEFAULT 0 CHECK(tax_paise>=0); ALTER TABLE purchase_items ADD COLUMN cgst_paise INTEGER NOT NULL DEFAULT 0 CHECK(cgst_paise>=0); ALTER TABLE purchase_items ADD COLUMN sgst_paise INTEGER NOT NULL DEFAULT 0 CHECK(sgst_paise>=0); ALTER TABLE purchase_items ADD COLUMN igst_paise INTEGER NOT NULL DEFAULT 0 CHECK(igst_paise>=0); UPDATE purchase_items SET taxable_paise=total_paise; INSERT INTO accounts(code,name,account_type) VALUES('1300','Input GST credit','asset'); PRAGMA user_version=12;";
            cmd.ExecuteNonQuery(); tx.Commit();
        }
    }

    private sealed record InventoryMovement(long Id, long ProductId, string Type, long QuantityDelta, long PurchaseItemId, long SaleItemId, long BuyingPricePaise, long PurchaseValuePaise, string Date);

    private static void BackfillInventoryValues(SqliteConnection db, SqliteTransaction tx)
    {
        var movements = new List<InventoryMovement>();
        using (var read = db.CreateCommand())
        {
            read.Transaction = tx;
            read.CommandText = "SELECT m.id,m.product_id,m.movement_type,m.quantity_delta_milli,COALESCE(m.purchase_item_id,0),COALESCE(m.sale_item_id,0),p.buying_price_paise,COALESCE(pi.total_paise,0),m.created_at_utc FROM stock_movements m JOIN products p ON p.id=m.product_id LEFT JOIN purchase_items pi ON pi.id=m.purchase_item_id ORDER BY m.product_id,m.id";
            using var rows = read.ExecuteReader();
            while (rows.Read()) movements.Add(new(rows.GetInt64(0), rows.GetInt64(1), rows.GetString(2), rows.GetInt64(3), rows.GetInt64(4), rows.GetInt64(5), rows.GetInt64(6), rows.GetInt64(7), rows.GetString(8)));
        }
        long currentProduct = 0, quantity = 0, value = 0;
        foreach (var m in movements)
        {
            if (currentProduct != m.ProductId) { currentProduct = m.ProductId; quantity = 0; value = 0; }
            var delta = 0L;
            if (m.Type == "opening")
            {
                delta = decimal.ToInt64(decimal.Round((decimal)m.QuantityDelta * m.BuyingPricePaise / 1000m, 0, MidpointRounding.AwayFromZero));
                if (delta > 0) JournalWriter.Post(db, tx, "opening-stock", m.Id.ToString(System.Globalization.CultureInfo.InvariantCulture), m.Date, "Opening stock valued at item buying price", new PostingLine("1200", delta, 0), new PostingLine("3000", 0, delta));
            }
            else if (m.Type == "purchase") delta = m.PurchaseValuePaise;
            else if (m.Type == "sale")
            {
                var sold = -m.QuantityDelta;
                delta = quantity <= 0 ? 0 : sold >= quantity ? value : decimal.ToInt64(decimal.Round((decimal)value * sold / quantity, 0, MidpointRounding.AwayFromZero));
                using var cost = db.CreateCommand(); cost.Transaction = tx; cost.CommandText = "UPDATE sale_items SET cost_paise=$cost WHERE id=$id"; cost.Parameters.AddWithValue("$cost", delta); cost.Parameters.AddWithValue("$id", m.SaleItemId); cost.ExecuteNonQuery();
                if (delta > 0) JournalWriter.Post(db, tx, "historical-cogs", m.Id.ToString(System.Globalization.CultureInfo.InvariantCulture), m.Date, "Historical sale cost estimated by moving weighted average", new PostingLine("5100", delta, 0), new PostingLine("1200", 0, delta));
                delta = -delta;
            }
            using (var update = db.CreateCommand())
            {
                update.Transaction = tx; update.CommandText = "UPDATE stock_movements SET value_delta_paise=$value WHERE id=$id"; update.Parameters.AddWithValue("$value", delta); update.Parameters.AddWithValue("$id", m.Id); update.ExecuteNonQuery();
            }
            quantity = checked(quantity + m.QuantityDelta); value = checked(value + delta);
        }
    }

    public void Add(string name, string sku, decimal price, decimal buyingPrice = 0) => Save(null, name, sku, price, buyingPrice);

    public void Save(long? id, string name, string sku, decimal price, decimal buyingPrice)
        => Save(id, name, sku, price, buyingPrice, "", "", "", "", "piece", "", "");

    public void Save(long? id, string name, string sku, decimal price, decimal buyingPrice, string brand, string category, string model, string size, string unit, string barcode, string hsnCode, string company = "")
        => Save(id, name, sku, price, buyingPrice, brand, category, model, size, unit, barcode, hsnCode, company, "", "", "");

    public void Save(long? id, string name, string sku, decimal price, decimal buyingPrice, string brand, string category, string model, string size, string unit, string barcode, string hsnCode, string company, string description)
        => Save(id, name, sku, price, buyingPrice, brand, category, model, size, unit, barcode, hsnCode, company, description, "", "");

    public void Save(long? id, string name, string sku, decimal price, decimal buyingPrice, string brand, string category, string model, string size, string unit, string barcode, string hsnCode, string company, string description, string productCategory, string subcategory)
        => Save(id, name, sku, price, buyingPrice, brand, category, model, size, unit, barcode, hsnCode, company, description, productCategory, subcategory, 0, false);

    public void Save(long? id, string name, string sku, decimal price, decimal buyingPrice, string brand, string category, string model, string size, string unit, string barcode, string hsnCode, string company, string description, string productCategory, string subcategory, int taxRateBasisPoints, bool priceIncludesTax)
    {
        name = name.Trim(); sku = sku.Trim(); brand=brand.Trim(); category=category.Trim(); model=model.Trim(); size=size.Trim(); unit=unit.Trim(); barcode=barcode.Trim(); hsnCode=hsnCode.Trim(); company=company.Trim(); description=description.Trim(); productCategory=productCategory.Trim(); subcategory=subcategory.Trim();
        if (name.Length is < 1 or > 240 || sku.Length is < 1 or > 80 || brand.Length>120 || category.Length>120 || model.Length>120 || size.Length>80 || unit.Length is <1 or >40 || barcode.Length>80 || hsnCode.Length>20 || company.Length>160 || description.Length>1000 || productCategory.Length>120 || subcategory.Length>120 || taxRateBasisPoints is <0 or >10000 || price < 0 || price > 9999999999999.99m || price != decimal.Round(price, 2) || buyingPrice < 0 || buyingPrice > 9999999999999.99m || buyingPrice != decimal.Round(buyingPrice, 2))
            throw new ArgumentException("Enter a name, a unique item code and a valid price with up to two decimal places.");
        using var db = Open(); using var cmd = db.CreateCommand();
        cmd.CommandText = id is null
            ? "INSERT INTO products (name,sku,price_paise,buying_price_paise,brand,category,model,size,unit,barcode,hsn_code,company,description,category_name,subcategory,tax_rate_basis_points,price_includes_tax,created_at_utc,updated_at_utc) VALUES ($name,$sku,$price,$buying,$brand,$category,$model,$size,$unit,$barcode,$hsn,$company,$description,$productCategory,$subcategory,$taxRate,$includesTax,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'))"
            : "UPDATE products SET name=$name,sku=$sku,price_paise=$price,buying_price_paise=$buying,brand=$brand,category=$category,model=$model,size=$size,unit=$unit,barcode=$barcode,hsn_code=$hsn,company=$company,description=$description,category_name=$productCategory,subcategory=$subcategory,tax_rate_basis_points=$taxRate,price_includes_tax=$includesTax,updated_at_utc=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=$id";
        if (id is not null) cmd.Parameters.AddWithValue("$id", id.Value);
        cmd.Parameters.AddWithValue("$name", name); cmd.Parameters.AddWithValue("$sku", sku); cmd.Parameters.AddWithValue("$price", decimal.ToInt64(price * 100));
        cmd.Parameters.AddWithValue("$buying", decimal.ToInt64(buyingPrice * 100));
        cmd.Parameters.AddWithValue("$brand",brand); cmd.Parameters.AddWithValue("$category",category); cmd.Parameters.AddWithValue("$model",model); cmd.Parameters.AddWithValue("$size",size); cmd.Parameters.AddWithValue("$unit",unit);
        cmd.Parameters.AddWithValue("$barcode",string.IsNullOrEmpty(barcode)?DBNull.Value:barcode); cmd.Parameters.AddWithValue("$hsn",string.IsNullOrEmpty(hsnCode)?DBNull.Value:hsnCode); cmd.Parameters.AddWithValue("$company",company); cmd.Parameters.AddWithValue("$description", description); cmd.Parameters.AddWithValue("$productCategory", productCategory); cmd.Parameters.AddWithValue("$subcategory", subcategory); cmd.Parameters.AddWithValue("$taxRate", taxRateBasisPoints); cmd.Parameters.AddWithValue("$includesTax", priceIncludesTax ? 1 : 0);
        if (cmd.ExecuteNonQuery() != 1) throw new InvalidOperationException("Item was not found.");
    }

    public IReadOnlyList<LocalProduct> List(string? search = null)
    {
        using var db = Open(); using var cmd = db.CreateCommand(); cmd.CommandText = "SELECT p.id,p.name,p.sku,p.price_paise,p.buying_price_paise,p.brand,p.category,p.model,p.size,p.unit,COALESCE(p.barcode,''),COALESCE(p.hsn_code,''),p.company,p.description,COALESCE((SELECT SUM(sm.quantity_delta_milli) FROM stock_movements sm WHERE sm.product_id=p.id),0),p.category_name,p.subcategory,p.tax_rate_basis_points,p.price_includes_tax FROM products p WHERE p.is_active=1 AND (instr(lower(p.name),lower($search))>0 OR instr(lower(p.sku),lower($search))>0 OR instr(lower(p.brand),lower($search))>0 OR instr(lower(p.category),lower($search))>0 OR instr(lower(p.category_name),lower($search))>0 OR instr(lower(p.subcategory),lower($search))>0 OR instr(lower(p.model),lower($search))>0 OR instr(lower(COALESCE(p.barcode,'')),lower($search))>0 OR instr(lower(p.company),lower($search))>0 OR instr(lower(p.size),lower($search))>0 OR instr(lower(p.description),lower($search))>0) ORDER BY p.name,p.id";
        cmd.Parameters.AddWithValue("$search", search?.Trim() ?? "");
        using var rows = cmd.ExecuteReader(); var products = new List<LocalProduct>();
        while (rows.Read()) products.Add(new(rows.GetInt64(0), rows.GetString(1), rows.GetString(2), rows.GetInt64(3), rows.GetInt64(4),rows.GetString(5),rows.GetString(6),rows.GetString(7),rows.GetString(8),rows.GetString(9),rows.GetString(10),rows.GetString(11),rows.GetString(12),rows.GetString(13),rows.GetInt64(14)/1000m,rows.GetString(15),rows.GetString(16),rows.GetInt32(17),rows.GetInt64(18)==1));
        return products;
    }

    public void BackupTo(string destination)
    {
        destination = Path.GetFullPath(destination);
        if (string.Equals(destination, path, StringComparison.OrdinalIgnoreCase) || File.Exists(destination)) throw new IOException("Choose a new backup file, different from the active database.");
        var directory = Path.GetDirectoryName(destination)!;
        if (!Directory.Exists(directory)) throw new DirectoryNotFoundException("Backup destination does not exist.");
        var temporary = Path.Combine(directory, $".pilot-backup-{Guid.NewGuid():N}.tmp");
        try
        {
            using (var source = Open())
            using (var target = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = temporary, Mode = SqliteOpenMode.ReadWriteCreate, Pooling = false }.ToString()))
            {
                target.Open(); source.BackupDatabase(target);
                using var check = target.CreateCommand(); check.CommandText = "PRAGMA integrity_check";
                if (!string.Equals(check.ExecuteScalar()?.ToString(), "ok", StringComparison.Ordinal)) throw new IOException("Backup integrity check failed.");
            }
            File.Move(temporary, destination, overwrite: false);
        }
        finally { if (File.Exists(temporary)) File.Delete(temporary); }
    }

    public string RestoreFrom(string source)
    {
        source = Path.GetFullPath(source); if (!File.Exists(source) || string.Equals(source, path, StringComparison.OrdinalIgnoreCase)) throw new IOException("Choose a separate existing Pilot backup file.");
        using (var check = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = source, Mode = SqliteOpenMode.ReadOnly, Pooling = false }.ToString()))
        {
            check.Open(); using var integrity = check.CreateCommand(); integrity.CommandText = "PRAGMA integrity_check";
            if (!string.Equals(integrity.ExecuteScalar()?.ToString(), "ok", StringComparison.Ordinal)) throw new IOException("The selected backup failed its integrity check.");
            using var schema = check.CreateCommand(); schema.CommandText = "PRAGMA user_version"; var version = Convert.ToInt32(schema.ExecuteScalar(), System.Globalization.CultureInfo.InvariantCulture);
            if (version > 12 || version < 1) throw new IOException("The selected file is not a supported Pilot database backup.");
        }
        var staged = path + ".restore-" + Guid.NewGuid().ToString("N");
        try
        {
            using (var input = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = source, Mode = SqliteOpenMode.ReadOnly, Pooling = false }.ToString()))
            using (var output = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = staged, Mode = SqliteOpenMode.ReadWriteCreate, Pooling = false }.ToString()))
            { input.Open(); output.Open(); input.BackupDatabase(output); }
            using (var verify = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = staged, Mode = SqliteOpenMode.ReadWrite, Pooling = false }.ToString()))
            { verify.Open(); using var fk = verify.CreateCommand(); fk.CommandText = "PRAGMA foreign_keys=ON; PRAGMA foreign_key_check"; using var reader = fk.ExecuteReader(); if (reader.Read()) throw new IOException("The selected backup has broken references."); }
            var safety = path + ".pre-restore-" + DateTime.UtcNow.ToString("yyyyMMddHHmmss", System.Globalization.CultureInfo.InvariantCulture) + ".db";
            if (File.Exists(path)) File.Copy(path, safety, overwrite: false);
            File.Move(staged, path, overwrite: true);
            return safety;
        }
        finally { if (File.Exists(staged)) File.Delete(staged); }
    }
}
