using Microsoft.Data.Sqlite;

namespace Pilot.Local;

public sealed record SaleLine(long ProductId, decimal Quantity, decimal UnitPrice);
public sealed record SaleRecord(long Id, string BillNumber, string CustomerName, string Date, long TotalPaise, long PaidPaise, long DuePaise)
{
    public string TotalDisplay => (TotalPaise / 100m).ToString("N2", System.Globalization.CultureInfo.GetCultureInfo("en-IN"));
    public string PaidDisplay => (PaidPaise / 100m).ToString("N2", System.Globalization.CultureInfo.GetCultureInfo("en-IN"));
    public string DueDisplay => (DuePaise / 100m).ToString("N2", System.Globalization.CultureInfo.GetCultureInfo("en-IN"));
    public string DateDisplay => Date.Length >= 10 ? Date[..10] : Date;
}
public sealed record SaleReceiptLine(string Name, string HsnCode, decimal Quantity, long UnitPricePaise, int TaxRateBasisPoints, bool PriceIncludesTax, long TaxablePaise, long TaxPaise, long CgstPaise, long SgstPaise, long IgstPaise, long TotalPaise);
public sealed record SaleReceipt(string BillNumber, string CustomerName, string BuyerGstin, string PlaceOfSupplyCode, string Date, ShopSettings Shop, long TotalPaise, long PaidPaise, long DuePaise, IReadOnlyList<SaleReceiptLine> Lines)
{
    public long TaxablePaise => Lines.Sum(x => x.TaxablePaise);
    public long TaxPaise => Lines.Sum(x => x.TaxPaise);
    public long CgstPaise => Lines.Sum(x => x.CgstPaise);
    public long SgstPaise => Lines.Sum(x => x.SgstPaise);
    public long IgstPaise => Lines.Sum(x => x.IgstPaise);
}

public sealed class SalesService(LocalCatalog catalog)
{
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
    private static long Money(decimal value)
    {
        if (value < 0 || value > 9_999_999_999m || value != decimal.Round(value, 2)) throw new ArgumentException("Enter a valid amount with up to two decimals.");
        return decimal.ToInt64(value * 100);
    }
    private static long Qty(decimal value)
    {
        if (value <= 0 || value > 1_000_000_000m || value != decimal.Round(value, 3)) throw new ArgumentException("Enter a positive quantity with up to three decimals.");
        return decimal.ToInt64(value * 1000);
    }

    public long Complete(Guid commandId, long? customerId, string? customerName, IReadOnlyList<SaleLine> lines, decimal paidAmount, string method = "cash", string placeOfSupplyCode = "", string? buyerGstin = null)
    {
        if (commandId == Guid.Empty || lines is null || lines.Count is < 1 or > 100 || lines.Any(x => x is null) || lines.Select(x => x.ProductId).Distinct().Count() != lines.Count)
            throw new ArgumentException("Enter 1–100 distinct items for the bill.");
        if (method is not ("cash" or "upi" or "bank")) throw new ArgumentException("Choose cash, UPI or bank.");
        var entries = lines.Select(x => (Line: x, Milli: Qty(x.Quantity), Price: Money(x.UnitPrice))).ToArray();
        var paid = Money(paidAmount);
        var shop = new ShopSettingsService(catalog).Get();
        using var db = catalog.Open(); using var tx = db.BeginTransaction(deferred: false);
        var contactGstin = "";
        if (customerId is not null)
        {
            if (Scalar(db, tx, "SELECT count(*) FROM customers WHERE id=$id AND is_active=1", ("$id", customerId.Value)) != 1) throw new ArgumentException("Customer not found.");
            using var buyerCmd = db.CreateCommand(); buyerCmd.Transaction = tx; buyerCmd.CommandText = "SELECT COALESCE(gstin,'') FROM customers WHERE id=$id"; buyerCmd.Parameters.AddWithValue("$id", customerId.Value); contactGstin = Convert.ToString(buyerCmd.ExecuteScalar(), System.Globalization.CultureInfo.InvariantCulture) ?? "";
        }
        buyerGstin = customerId is not null ? contactGstin : (buyerGstin ?? "").Trim().ToUpperInvariant();
        var buyerState = GstRegistration.StateCodeFromGstin(buyerGstin);
        var sellerState = GstRegistration.StateCodeFromGstin(shop.Gstin);
        if (!string.IsNullOrWhiteSpace(shop.Gstin) && sellerState is null) throw new ArgumentException("The shop GSTIN state code is invalid. Correct it in Settings before billing.");
        var supplyCode = placeOfSupplyCode;
        if (!GstRegistration.States.Any(x => x.Code == supplyCode)) supplyCode = buyerState ?? sellerState ?? "";
        var interstate = sellerState is not null && supplyCode.Length > 0 && sellerState != supplyCode;
        var calculated = new List<(SaleLine Line, long Milli, long Price, string Name, string Hsn, int Rate, bool Includes, GstCalculation Gst, long Cost)>();
        foreach (var entry in entries)
        {
            using var productCmd = db.CreateCommand(); productCmd.Transaction = tx;
            productCmd.CommandText = "SELECT name,COALESCE(hsn_code,''),tax_rate_basis_points,price_includes_tax FROM products WHERE id=$id AND is_active=1"; productCmd.Parameters.AddWithValue("$id", entry.Line.ProductId);
            using var productReader = productCmd.ExecuteReader(); if (!productReader.Read()) throw new ArgumentException("Item not found.");
            var name = productReader.GetString(0); var hsn = productReader.GetString(1); var savedRate = productReader.GetInt32(2); var includes = productReader.GetInt32(3) == 1; productReader.Close();
            var stock = Scalar(db, tx, "SELECT COALESCE(SUM(quantity_delta_milli),0) FROM stock_movements WHERE product_id=$id", ("$id", entry.Line.ProductId));
            if (stock < entry.Milli) throw new InvalidOperationException($"There is not enough stock for {name}.");
            var inventoryValue = Scalar(db, tx, "SELECT COALESCE(SUM(value_delta_paise),0) FROM stock_movements WHERE product_id=$id", ("$id", entry.Line.ProductId));
            if (inventoryValue < 0) throw new InvalidOperationException($"Inventory value for {name} is invalid. Reconcile stock before billing.");
            var cost = stock <= 0 ? 0 : entry.Milli >= stock ? inventoryValue : decimal.ToInt64(decimal.Round((decimal)inventoryValue * entry.Milli / stock, 0, MidpointRounding.AwayFromZero));
            var rate = sellerState is null ? 0 : savedRate;
            if (rate > 0 && supplyCode.Length == 0) throw new ArgumentException("Select place of supply, or set the customer's GSTIN, before applying GST.");
            var gst = GstCalculator.Calculate(entry.Line.Quantity, entry.Line.UnitPrice, rate, includes, interstate);
            calculated.Add((entry.Line, entry.Milli, entry.Price, name, hsn, rate, includes, gst, cost));
        }
        var total = calculated.Aggregate(0L, (sum, x) => checked(sum + x.Gst.TotalPaise));
        if (total <= 0) throw new ArgumentException("A bill total must be greater than zero.");
        if (paid > total) throw new ArgumentException("Received amount cannot exceed the bill total.");
        if (paid < total && customerId is null && string.IsNullOrWhiteSpace(customerName)) throw new ArgumentException("Enter a customer name when any amount will remain due.");
        var bill = Scalar(db, tx, "SELECT COALESCE(MAX(CAST(bill_number AS INTEGER)),0)+1 FROM sales").ToString(System.Globalization.CultureInfo.InvariantCulture);
        using (var saleCmd = db.CreateCommand())
        {
            saleCmd.Transaction = tx;
            saleCmd.CommandText = "INSERT INTO sales(command_id,bill_number,customer_id,customer_name_snapshot,sale_at_utc,created_at_utc,total_paise,seller_name_snapshot,seller_address_snapshot,seller_phone_snapshot,seller_gstin_snapshot,seller_show_payments_snapshot,place_of_supply_code,buyer_gstin_snapshot) VALUES($command,$bill,$customer,$name,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'),$total,$sellerName,$sellerAddress,$sellerPhone,$sellerGstin,$showPayments,$supply,$buyerGstin)";
            saleCmd.Parameters.AddWithValue("$command", commandId.ToString("D")); saleCmd.Parameters.AddWithValue("$bill", bill);
            saleCmd.Parameters.AddWithValue("$customer", customerId is null ? DBNull.Value : customerId.Value);
            saleCmd.Parameters.AddWithValue("$name", (object?)customerName?.Trim() ?? DBNull.Value); saleCmd.Parameters.AddWithValue("$total", total);
            saleCmd.Parameters.AddWithValue("$sellerName", shop.ShopName); saleCmd.Parameters.AddWithValue("$sellerAddress", shop.Address); saleCmd.Parameters.AddWithValue("$sellerPhone", shop.Phone); saleCmd.Parameters.AddWithValue("$sellerGstin", shop.Gstin); saleCmd.Parameters.AddWithValue("$showPayments", shop.ShowBillPaymentDetails ? 1 : 0); saleCmd.Parameters.AddWithValue("$supply", supplyCode); saleCmd.Parameters.AddWithValue("$buyerGstin", buyerGstin); saleCmd.ExecuteNonQuery();
        }
        var saleId = Scalar(db, tx, "SELECT last_insert_rowid()");
        foreach (var x in calculated)
        {
            Execute(db, tx, "INSERT INTO sale_items(sale_id,product_id,name_snapshot,sku_snapshot,unit_snapshot,quantity_milli,unit_price_paise,total_paise,hsn_code_snapshot,tax_rate_basis_points,price_includes_tax,taxable_paise,tax_paise,cgst_paise,sgst_paise,igst_paise,cost_paise) SELECT $sale,id,name,sku,unit,$qty,$price,$total,$hsn,$rate,$includes,$taxable,$tax,$cgst,$sgst,$igst,$cost FROM products WHERE id=$product",
                ("$sale", saleId), ("$product", x.Line.ProductId), ("$qty", x.Milli), ("$price", x.Price), ("$total", x.Gst.TotalPaise), ("$hsn", x.Hsn), ("$rate", x.Rate), ("$includes", x.Includes ? 1 : 0), ("$taxable", x.Gst.TaxablePaise), ("$tax", x.Gst.TaxPaise), ("$cgst", x.Gst.CgstPaise), ("$sgst", x.Gst.SgstPaise), ("$igst", x.Gst.IgstPaise), ("$cost", x.Cost));
            var lineId = Scalar(db, tx, "SELECT last_insert_rowid()");
            Execute(db, tx, "INSERT INTO stock_movements(product_id,movement_type,quantity_delta_milli,value_delta_paise,sale_item_id,created_at_utc) VALUES($product,'sale',-$qty,-$cost,$line,strftime('%Y-%m-%dT%H:%M:%fZ','now'))", ("$product", x.Line.ProductId), ("$qty", x.Milli), ("$cost", x.Cost), ("$line", lineId));
        }
        var taxableTotal = calculated.Aggregate(0L, (sum, x) => checked(sum + x.Gst.TaxablePaise));
        var taxTotal = calculated.Aggregate(0L, (sum, x) => checked(sum + x.Gst.TaxPaise));
        var cogsTotal = calculated.Aggregate(0L, (sum, x) => checked(sum + x.Cost));
        var saleDate = DateTime.UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", System.Globalization.CultureInfo.InvariantCulture);
        var salePostings = new List<PostingLine> { new("1100", total, 0), new("4000", 0, taxableTotal) };
        if (taxTotal > 0) salePostings.Add(new("2100", 0, taxTotal));
        if (cogsTotal > 0) { salePostings.Add(new("5100", cogsTotal, 0)); salePostings.Add(new("1200", 0, cogsTotal)); }
        JournalWriter.Post(db, tx, "sale", saleId.ToString(System.Globalization.CultureInfo.InvariantCulture), saleDate, "Sale bill " + bill, salePostings.ToArray());
        if (paid > 0)
        {
            var paymentCommand = "sale:" + commandId.ToString("D");
            Execute(db, tx, "INSERT INTO sale_payments(command_id,sale_id,amount_paise,method,paid_at_utc,created_at_utc) VALUES($command,$sale,$amount,$method,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'))", ("$command", paymentCommand), ("$sale", saleId), ("$amount", paid), ("$method", method));
            var cashCode = method == "cash" ? "1000" : "1010";
            JournalWriter.Post(db, tx, "sale-payment", paymentCommand, saleDate, "Payment received for bill " + bill, new(cashCode, paid, 0), new("1100", 0, paid));
        }
        tx.Commit(); return saleId;
    }

    public void RecordPayment(Guid commandId, long saleId, decimal amount, string method)
    {
        if (commandId == Guid.Empty || method is not ("cash" or "upi" or "bank")) throw new ArgumentException("Choose a valid payment method.");
        var paise = Money(amount); if (paise <= 0) throw new ArgumentException("Enter an amount greater than zero.");
        using var db = catalog.Open(); using var tx = db.BeginTransaction(deferred: false);
        if (Scalar(db, tx, "SELECT count(*) FROM sales WHERE id=$id", ("$id", saleId)) != 1) throw new ArgumentException("Bill not found.");
        var paymentCommand = commandId.ToString("D");
        Execute(db, tx, "INSERT INTO sale_payments(command_id,sale_id,amount_paise,method,paid_at_utc,created_at_utc) VALUES($command,$sale,$amount,$method,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'))", ("$command", paymentCommand), ("$sale", saleId), ("$amount", paise), ("$method", method));
        var cashCode = method == "cash" ? "1000" : "1010";
        JournalWriter.Post(db, tx, "sale-payment", paymentCommand, DateTime.UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", System.Globalization.CultureInfo.InvariantCulture), "Customer repayment for bill " + saleId, new(cashCode, paise, 0), new("1100", 0, paise));
        tx.Commit();
    }

    public IReadOnlyList<SaleRecord> List(string? search = null)
    {
        using var db = catalog.Open(); using var cmd = db.CreateCommand();
        cmd.CommandText = "SELECT s.id,s.bill_number,COALESCE(s.customer_name_snapshot,'Walk-in'),s.sale_at_utc,s.total_paise,COALESCE(SUM(p.amount_paise),0),s.total_paise-COALESCE(SUM(p.amount_paise),0) FROM sales s LEFT JOIN sale_payments p ON p.sale_id=s.id WHERE instr(lower(s.bill_number),lower($q))>0 OR instr(lower(COALESCE(s.customer_name_snapshot,'')),lower($q))>0 GROUP BY s.id ORDER BY s.id DESC LIMIT 300"; cmd.Parameters.AddWithValue("$q", search?.Trim() ?? "");
        using var r = cmd.ExecuteReader(); var result = new List<SaleRecord>(); while (r.Read()) result.Add(new(r.GetInt64(0), r.GetString(1), r.GetString(2), r.GetString(3), r.GetInt64(4), r.GetInt64(5), r.GetInt64(6))); return result;
    }

    public SaleReceipt Receipt(long saleId)
    {
        using var db = catalog.Open(); using var cmd = db.CreateCommand();
        cmd.CommandText = "SELECT s.bill_number,COALESCE(s.customer_name_snapshot,'Walk-in'),COALESCE(s.buyer_gstin_snapshot,''),COALESCE(s.place_of_supply_code,''),s.sale_at_utc,s.seller_name_snapshot,s.seller_address_snapshot,s.seller_phone_snapshot,s.seller_gstin_snapshot,s.seller_show_payments_snapshot,s.total_paise,COALESCE(SUM(p.amount_paise),0) FROM sales s LEFT JOIN sale_payments p ON p.sale_id=s.id WHERE s.id=$id GROUP BY s.id"; cmd.Parameters.AddWithValue("$id", saleId);
        using var r = cmd.ExecuteReader(); if (!r.Read()) throw new ArgumentException("Bill not found."); var bill = r.GetString(0); var customer = r.GetString(1); var buyerGstin = r.GetString(2); var place = r.GetString(3); var date = r.GetString(4); var shop = new ShopSettings(r.GetString(5), r.GetString(6), r.GetString(7), r.GetString(8), r.GetInt64(9) == 1); var total = r.GetInt64(10); var paid = r.GetInt64(11); r.Close();
        using var linesCmd = db.CreateCommand(); linesCmd.CommandText = "SELECT name_snapshot,hsn_code_snapshot,quantity_milli,unit_price_paise,tax_rate_basis_points,price_includes_tax,taxable_paise,tax_paise,cgst_paise,sgst_paise,igst_paise,total_paise FROM sale_items WHERE sale_id=$id ORDER BY id"; linesCmd.Parameters.AddWithValue("$id", saleId); using var lr = linesCmd.ExecuteReader(); var lines = new List<SaleReceiptLine>();
        while (lr.Read()) lines.Add(new(lr.GetString(0), lr.GetString(1), lr.GetInt64(2)/1000m, lr.GetInt64(3), lr.GetInt32(4), lr.GetInt32(5)==1, lr.GetInt64(6), lr.GetInt64(7), lr.GetInt64(8), lr.GetInt64(9), lr.GetInt64(10), lr.GetInt64(11)));
        return new(bill, customer, buyerGstin, place, date, shop, total, paid, total-paid, lines);
    }
}
