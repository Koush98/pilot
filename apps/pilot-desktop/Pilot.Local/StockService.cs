using Microsoft.Data.Sqlite;

namespace Pilot.Local;

public sealed record PurchaseLine(long ProductId, decimal Quantity, decimal UnitCost, int TaxRateBasisPoints = 0, bool PriceIncludesTax = false, bool InputTaxCreditEligible = false);
public sealed class StockService(LocalCatalog catalog)
{
    private static long Quantity(decimal value)
    {
        if (value <= 0 || value > 1_000_000_000m || value != decimal.Round(value, 3)) throw new ArgumentException("Enter a positive quantity with up to three decimals.");
        return decimal.ToInt64(value * 1000);
    }
    private static long Price(decimal value)
    {
        if (value < 0 || value > 9_999_999_999m || value != decimal.Round(value, 2)) throw new ArgumentException("Enter a valid cost with up to two decimals.");
        return decimal.ToInt64(value * 100);
    }
    private static long Scalar(SqliteConnection db, SqliteTransaction tx, string sql, params (string Name, object Value)[] args)
    {
        using var cmd = db.CreateCommand(); cmd.Transaction = tx; cmd.CommandText = sql;
        foreach (var (name, value) in args) cmd.Parameters.AddWithValue(name, value);
        return Convert.ToInt64(cmd.ExecuteScalar(), System.Globalization.CultureInfo.InvariantCulture);
    }
    private static void Execute(SqliteConnection db, SqliteTransaction tx, string sql, params (string Name, object Value)[] args)
    {
        using var cmd = db.CreateCommand(); cmd.Transaction = tx; cmd.CommandText = sql;
        foreach (var (name, value) in args) cmd.Parameters.AddWithValue(name, value);
        cmd.ExecuteNonQuery();
    }

    public decimal Balance(long productId)
    {
        using var db = catalog.Open(); using var tx = db.BeginTransaction();
        return Scalar(db, tx, "SELECT COALESCE(SUM(quantity_delta_milli),0) FROM stock_movements WHERE product_id=$id", ("$id", productId)) / 1000m;
    }

    public void Opening(long productId, decimal quantity)
    {
        var milli = Quantity(quantity); using var db = catalog.Open(); using var tx = db.BeginTransaction();
        using var product = db.CreateCommand(); product.Transaction = tx; product.CommandText = "SELECT buying_price_paise FROM products WHERE id=$id AND is_active=1"; product.Parameters.AddWithValue("$id", productId);
        var buyingPrice = product.ExecuteScalar(); if (buyingPrice is null or DBNull) throw new ArgumentException("Item not found.");
        var unitCostPaise = Convert.ToInt64(buyingPrice, System.Globalization.CultureInfo.InvariantCulture);
        if (unitCostPaise <= 0) throw new ArgumentException("Enter this item's buying price before recording opening stock so inventory can be valued.");
        if (Scalar(db, tx, "SELECT count(*) FROM stock_movements WHERE product_id=$id", ("$id", productId)) != 0) throw new InvalidOperationException("Opening stock can only be entered before stock movements.");
        var valuePaise = decimal.ToInt64(decimal.Round((decimal)milli * unitCostPaise / 1000m, 0, MidpointRounding.AwayFromZero));
        Execute(db, tx, "INSERT INTO stock_movements(product_id,movement_type,quantity_delta_milli,value_delta_paise,created_at_utc) VALUES($id,'opening',$quantity,$value,strftime('%Y-%m-%dT%H:%M:%fZ','now'))", ("$id", productId), ("$quantity", milli), ("$value", valuePaise));
        if (valuePaise > 0) JournalWriter.Post(db, tx, "opening-stock", Scalar(db, tx, "SELECT last_insert_rowid()").ToString(System.Globalization.CultureInfo.InvariantCulture), DateTime.UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", System.Globalization.CultureInfo.InvariantCulture), "Opening inventory at item buying price", new("1200", valuePaise, 0), new("3000", 0, valuePaise));
        tx.Commit();
    }

    public long Purchase(Guid commandId, long supplierId, string invoiceNumber, DateOnly date, IReadOnlyList<PurchaseLine> lines)
    {
        invoiceNumber = invoiceNumber.Trim();
        if (commandId == Guid.Empty || invoiceNumber.Length is < 1 or > 100 || date == default || lines is null || lines.Count is < 1 or > 100 || lines.Any(l => l is null) || lines.Select(l => l.ProductId).Distinct().Count() != lines.Count)
            throw new ArgumentException("Enter a supplier invoice and 1–100 distinct items.");
        var amounts = lines.Select(l => (Line: l, Milli: Quantity(l.Quantity), Cost: Price(l.UnitCost))).ToArray();
        if (amounts.Any(x => x.Cost <= 0 || x.Line.TaxRateBasisPoints is < 0 or > 10000)) throw new ArgumentException("Purchase unit costs must be positive and tax rates must be valid.");
        using var db = catalog.Open(); using var tx = db.BeginTransaction(deferred: false);
        var shop = new ShopSettingsService(catalog).Get(); var buyerState = GstRegistration.StateCodeFromGstin(shop.Gstin);
        using var supplierCmd = db.CreateCommand(); supplierCmd.Transaction = tx; supplierCmd.CommandText = "SELECT name,COALESCE(gstin,'') FROM suppliers WHERE id=$id AND is_active=1"; supplierCmd.Parameters.AddWithValue("$id", supplierId);
        using var supplierReader = supplierCmd.ExecuteReader(); if (!supplierReader.Read()) throw new ArgumentException("Supplier not found."); var supplierName = supplierReader.GetString(0); var supplierGstin = supplierReader.GetString(1); supplierReader.Close();
        var supplierState = GstRegistration.StateCodeFromGstin(supplierGstin);
        if (amounts.Any(x => x.Line.TaxRateBasisPoints > 0) && (buyerState is null || supplierState is null)) throw new ArgumentException("For GST purchases, set valid GSTINs for the shop and supplier to determine tax treatment.");
        if (amounts.Any(x => x.Line.InputTaxCreditEligible && x.Line.TaxRateBasisPoints == 0)) throw new ArgumentException("Input tax credit cannot be selected for a zero-rated purchase line.");
        var interstate = buyerState is not null && supplierState is not null && buyerState != supplierState;
        var calculated = new List<(PurchaseLine Line, long Milli, long Cost, string Name, string Unit, string Hsn, GstCalculation Gst, long InventoryValue, bool InputCredit)>();
        foreach (var x in amounts)
        {
            using var productCmd = db.CreateCommand(); productCmd.Transaction = tx; productCmd.CommandText = "SELECT name,unit,COALESCE(hsn_code,'') FROM products WHERE id=$id AND is_active=1"; productCmd.Parameters.AddWithValue("$id", x.Line.ProductId);
            using var reader = productCmd.ExecuteReader(); if (!reader.Read()) throw new ArgumentException("Item not found."); var name = reader.GetString(0); var unit = reader.GetString(1); var hsn = reader.GetString(2); reader.Close();
            var gst = GstCalculator.Calculate(x.Line.Quantity, x.Line.UnitCost, x.Line.TaxRateBasisPoints, x.Line.PriceIncludesTax, interstate);
            var inputCredit = x.Line.InputTaxCreditEligible && buyerState is not null && supplierState is not null && x.Line.TaxRateBasisPoints > 0;
            calculated.Add((x.Line, x.Milli, x.Cost, name, unit, hsn, gst, inputCredit ? gst.TaxablePaise : gst.TotalPaise, inputCredit));
        }
        var total = calculated.Aggregate(0L, (sum, x) => checked(sum + x.Gst.TotalPaise));
        var inventoryTotal = calculated.Aggregate(0L, (sum, x) => checked(sum + x.InventoryValue));
        var inputTaxTotal = calculated.Where(x => x.InputCredit).Aggregate(0L, (sum, x) => checked(sum + x.Gst.TaxPaise));
        Execute(db, tx, "INSERT INTO purchases(command_id,supplier_id,invoice_number,invoice_date,supplier_name_snapshot,total_paise,buyer_gstin_snapshot,supplier_gstin_snapshot,place_of_supply_code,created_at_utc) SELECT $command,id,$invoice,$date,$supplierName,$total,$buyerGstin,$supplierGstin,$place,strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM suppliers WHERE id=$supplier", ("$command", commandId.ToString("D")), ("$invoice", invoiceNumber), ("$date", date.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture)), ("$supplierName", supplierName), ("$total", total), ("$buyerGstin", shop.Gstin), ("$supplierGstin", supplierGstin), ("$place", buyerState ?? ""), ("$supplier", supplierId));
        var purchaseId = Scalar(db, tx, "SELECT last_insert_rowid()");
        foreach (var x in calculated)
        {
            Execute(db, tx, "INSERT INTO purchase_items(purchase_id,product_id,name_snapshot,unit_snapshot,quantity_milli,unit_cost_paise,total_paise,hsn_code_snapshot,tax_rate_basis_points,price_includes_tax,taxable_paise,tax_paise,cgst_paise,sgst_paise,igst_paise) SELECT $purchase,id,name,unit,$quantity,$cost,$total,$hsn,$rate,$includes,$taxable,$tax,$cgst,$sgst,$igst FROM products WHERE id=$product", ("$purchase", purchaseId), ("$product", x.Line.ProductId), ("$quantity", x.Milli), ("$cost", x.Cost), ("$total", x.Gst.TotalPaise), ("$hsn", x.Hsn), ("$rate", x.Line.TaxRateBasisPoints), ("$includes", x.Line.PriceIncludesTax ? 1 : 0), ("$taxable", x.Gst.TaxablePaise), ("$tax", x.Gst.TaxPaise), ("$cgst", x.Gst.CgstPaise), ("$sgst", x.Gst.SgstPaise), ("$igst", x.Gst.IgstPaise));
            var lineId = Scalar(db, tx, "SELECT last_insert_rowid()");
            Execute(db, tx, "INSERT INTO stock_movements(product_id,movement_type,quantity_delta_milli,value_delta_paise,purchase_item_id,created_at_utc) VALUES($product,'purchase',$quantity,$value,$line,strftime('%Y-%m-%dT%H:%M:%fZ','now'))", ("$product", x.Line.ProductId), ("$quantity", x.Milli), ("$value", x.InventoryValue), ("$line", lineId));
        }
        if (total > 0)
        {
            var dateText = date.ToDateTime(TimeOnly.MinValue).ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", System.Globalization.CultureInfo.InvariantCulture);
            var postingLines = new List<PostingLine> { new("1200", inventoryTotal, 0), new("2000", 0, total) };
            if (inputTaxTotal > 0) { postingLines.Add(new("1300", inputTaxTotal, 0)); postingLines[1] = new("2000", 0, checked(inventoryTotal + inputTaxTotal)); }
            JournalWriter.Post(db, tx, "purchase", purchaseId.ToString(System.Globalization.CultureInfo.InvariantCulture), dateText, "Supplier invoice " + invoiceNumber, postingLines.ToArray());
        }
        tx.Commit(); return purchaseId;
    }
}
