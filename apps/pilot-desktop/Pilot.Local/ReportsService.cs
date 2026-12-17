using System.Globalization;
using Microsoft.Data.Sqlite;

namespace Pilot.Local;

public enum ReportKind { Sales, Purchases, StockMovements }

public sealed record ReportRow(
    string Date,
    string Type,
    string Reference,
    string Party,
    string Item,
    string Quantity,
    long TotalPaise,
    long PaidPaise,
    long DuePaise,
    decimal StockChange,
    decimal CurrentStock,
    string Unit)
{
    public string DateDisplay => DateTimeOffset.TryParse(Date, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var date)
        ? date.ToLocalTime().ToString("dd-MMM-yyyy HH:mm", CultureInfo.GetCultureInfo("en-IN")) : Date;
    public string TotalDisplay => Unit.Length == 0 ? $"₹{TotalPaise / 100m:N2}" : "—";
    public string PaidDisplay => Unit.Length == 0 ? $"₹{PaidPaise / 100m:N2}" : "—";
    public string DueDisplay => Unit.Length == 0 ? $"₹{DuePaise / 100m:N2}" : "—";
    public string StockChangeDisplay => Type == "Opening" || Type == "Purchase" ? $"+{StockChange:0.###} {Unit}" : Type == "Sale" ? $"{StockChange:0.###} {Unit}" : "—";
    public string CurrentStockDisplay => Unit.Length == 0 ? "—" : $"{CurrentStock:0.###} {Unit}";
}

public sealed record ReportSummary(int RecordCount, long TotalPaise, long PaidPaise, long DuePaise, int StockIncreaseCount, int StockDecreaseCount);
public sealed record ReportResult(IReadOnlyList<ReportRow> Rows, ReportSummary Summary);

public sealed class ReportsService(LocalCatalog catalog)
{
    private static void Add(SqliteCommand command, string name, object? value) => command.Parameters.AddWithValue(name, value ?? DBNull.Value);
    private static string LocalStartUtc(DateOnly date) => DateTime.SpecifyKind(date.ToDateTime(TimeOnly.MinValue), DateTimeKind.Local).ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture);
    private static string LocalEndUtc(DateOnly date) => LocalStartUtc(date.AddDays(1));

    public ReportResult Run(ReportKind kind, DateOnly? from, DateOnly? through, long? customerId = null, long? supplierId = null, long? productId = null, string? search = null)
    {
        if (from is not null && through is not null && from > through) throw new ArgumentException("Start date must be on or before end date.");
        var query = search?.Trim() ?? "";
        using var db = catalog.Open();
        var rows = kind switch
        {
            ReportKind.Sales => Sales(db, from, through, customerId, productId, query),
            ReportKind.Purchases => Purchases(db, from, through, supplierId, productId, query),
            ReportKind.StockMovements => Stock(db, from, through, customerId, supplierId, productId, query),
            _ => throw new ArgumentOutOfRangeException(nameof(kind))
        };
        var total = rows.Aggregate(0L, (sum, row) => checked(sum + row.TotalPaise));
        var paid = rows.Aggregate(0L, (sum, row) => checked(sum + row.PaidPaise));
        var due = rows.Aggregate(0L, (sum, row) => checked(sum + row.DuePaise));
        return new(rows, new(rows.Count, total, paid, due,
            rows.Count(row => row.StockChange > 0), rows.Count(row => row.StockChange < 0)));
    }

    private static IReadOnlyList<ReportRow> Sales(SqliteConnection db, DateOnly? from, DateOnly? through, long? customerId, long? productId, string search)
    {
        using var cmd = db.CreateCommand();
        cmd.CommandText = """
            SELECT s.sale_at_utc,'Sale',s.bill_number,COALESCE(s.customer_name_snapshot,'Walk-in'),
              COALESCE((SELECT group_concat(lines.item_name, ', ') FROM (SELECT DISTINCT name_snapshot AS item_name FROM sale_items WHERE sale_id=s.id ORDER BY name_snapshot) lines),''),
              (SELECT COUNT(*) FROM sale_items WHERE sale_id=s.id),s.total_paise,COALESCE((SELECT SUM(amount_paise) FROM sale_payments WHERE sale_id=s.id),0),
              s.total_paise-COALESCE((SELECT SUM(amount_paise) FROM sale_payments WHERE sale_id=s.id),0)
            FROM sales s
            WHERE ($from IS NULL OR s.sale_at_utc >= $from) AND ($before IS NULL OR s.sale_at_utc < $before)
              AND ($customer IS NULL OR s.customer_id=$customer)
              AND ($product IS NULL OR EXISTS(SELECT 1 FROM sale_items si WHERE si.sale_id=s.id AND si.product_id=$product))
              AND ($q='' OR instr(lower(s.bill_number),lower($q))>0 OR instr(lower(COALESCE(s.customer_name_snapshot,'')),lower($q))>0 OR EXISTS(SELECT 1 FROM sale_items si JOIN products pr ON pr.id=si.product_id WHERE si.sale_id=s.id AND (instr(lower(si.name_snapshot),lower($q))>0 OR instr(lower(si.sku_snapshot),lower($q))>0 OR instr(lower(pr.brand),lower($q))>0 OR instr(lower(pr.category_name),lower($q))>0 OR instr(lower(pr.subcategory),lower($q))>0 OR instr(lower(pr.category),lower($q))>0 OR instr(lower(pr.model),lower($q))>0 OR instr(lower(pr.size),lower($q))>0 OR instr(lower(pr.description),lower($q))>0 OR instr(lower(COALESCE(pr.barcode,'')),lower($q))>0)))
            ORDER BY s.sale_at_utc DESC,s.id DESC
            """;
        Add(cmd, "$from", from is null ? null : LocalStartUtc(from.Value)); Add(cmd, "$before", through is null ? null : LocalEndUtc(through.Value)); Add(cmd, "$customer", customerId); Add(cmd, "$product", productId); Add(cmd, "$q", search);
        using var reader = cmd.ExecuteReader(); var rows = new List<ReportRow>();
        while (reader.Read()) rows.Add(new(reader.GetString(0), reader.GetString(1), reader.GetString(2), reader.GetString(3), reader.GetString(4), $"{reader.GetInt64(5)} line(s)", reader.GetInt64(6), reader.GetInt64(7), reader.GetInt64(8), 0, 0, ""));
        return rows;
    }

    private static IReadOnlyList<ReportRow> Purchases(SqliteConnection db, DateOnly? from, DateOnly? through, long? supplierId, long? productId, string search)
    {
        using var cmd = db.CreateCommand();
        cmd.CommandText = """
            SELECT p.invoice_date,'Purchase',p.invoice_number,p.supplier_name_snapshot,
              COALESCE((SELECT group_concat(lines.item_name, ', ') FROM (SELECT DISTINCT name_snapshot AS item_name FROM purchase_items WHERE purchase_id=p.id ORDER BY name_snapshot) lines),''),
              (SELECT COUNT(*) FROM purchase_items WHERE purchase_id=p.id),p.total_paise,p.paid_paise,p.total_paise-p.paid_paise
            FROM purchases p
            WHERE ($from IS NULL OR p.invoice_date >= $from) AND ($through IS NULL OR p.invoice_date <= $through)
              AND ($supplier IS NULL OR p.supplier_id=$supplier)
              AND ($product IS NULL OR EXISTS(SELECT 1 FROM purchase_items pi WHERE pi.purchase_id=p.id AND pi.product_id=$product))
              AND ($q='' OR instr(lower(p.invoice_number),lower($q))>0 OR instr(lower(p.supplier_name_snapshot),lower($q))>0 OR EXISTS(SELECT 1 FROM purchase_items pi JOIN products pr ON pr.id=pi.product_id WHERE pi.purchase_id=p.id AND (instr(lower(pi.name_snapshot),lower($q))>0 OR instr(lower(pr.sku),lower($q))>0 OR instr(lower(pr.brand),lower($q))>0 OR instr(lower(pr.category_name),lower($q))>0 OR instr(lower(pr.subcategory),lower($q))>0 OR instr(lower(pr.category),lower($q))>0 OR instr(lower(pr.model),lower($q))>0 OR instr(lower(pr.size),lower($q))>0 OR instr(lower(pr.description),lower($q))>0 OR instr(lower(COALESCE(pr.barcode,'')),lower($q))>0)))
            ORDER BY p.invoice_date DESC,p.id DESC
            """;
        Add(cmd, "$from", from?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)); Add(cmd, "$through", through?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)); Add(cmd, "$supplier", supplierId); Add(cmd, "$product", productId); Add(cmd, "$q", search);
        using var reader = cmd.ExecuteReader(); var rows = new List<ReportRow>();
        while (reader.Read()) rows.Add(new(reader.GetString(0), reader.GetString(1), reader.GetString(2), reader.GetString(3), reader.GetString(4), $"{reader.GetInt64(5)} line(s)", reader.GetInt64(6), reader.GetInt64(7), reader.GetInt64(8), 0, 0, ""));
        return rows;
    }

    private static IReadOnlyList<ReportRow> Stock(SqliteConnection db, DateOnly? from, DateOnly? through, long? customerId, long? supplierId, long? productId, string search)
    {
        using var cmd = db.CreateCommand();
        cmd.CommandText = """
            SELECT m.created_at_utc,
              CASE m.movement_type WHEN 'opening' THEN 'Opening' WHEN 'purchase' THEN 'Purchase' ELSE 'Sale' END,
              COALESCE(s.bill_number,p.invoice_number,'Opening stock'),COALESCE(s.customer_name_snapshot,p.supplier_name_snapshot,''),
              pr.name,ABS(m.quantity_delta_milli)/1000.0,pr.unit,m.quantity_delta_milli/1000.0,
              COALESCE((SELECT SUM(m2.quantity_delta_milli) FROM stock_movements m2 WHERE m2.product_id=pr.id),0)/1000.0
            FROM stock_movements m JOIN products pr ON pr.id=m.product_id
            LEFT JOIN sale_items si ON si.id=m.sale_item_id LEFT JOIN sales s ON s.id=si.sale_id
            LEFT JOIN purchase_items pi ON pi.id=m.purchase_item_id LEFT JOIN purchases p ON p.id=pi.purchase_id
            WHERE ($from IS NULL OR m.created_at_utc >= $from) AND ($before IS NULL OR m.created_at_utc < $before)
              AND ($customer IS NULL OR s.customer_id=$customer) AND ($supplier IS NULL OR p.supplier_id=$supplier)
              AND ($product IS NULL OR m.product_id=$product)
              AND ($q='' OR instr(lower(pr.name),lower($q))>0 OR instr(lower(pr.sku),lower($q))>0 OR instr(lower(pr.brand),lower($q))>0 OR instr(lower(pr.category_name),lower($q))>0 OR instr(lower(pr.subcategory),lower($q))>0 OR instr(lower(pr.category),lower($q))>0 OR instr(lower(pr.model),lower($q))>0 OR instr(lower(COALESCE(s.bill_number,p.invoice_number,'')),lower($q))>0 OR instr(lower(COALESCE(s.customer_name_snapshot,p.supplier_name_snapshot,'')),lower($q))>0)
            ORDER BY m.created_at_utc DESC,m.id DESC
            """;
        Add(cmd, "$from", from is null ? null : LocalStartUtc(from.Value)); Add(cmd, "$before", through is null ? null : LocalEndUtc(through.Value)); Add(cmd, "$customer", customerId); Add(cmd, "$supplier", supplierId); Add(cmd, "$product", productId); Add(cmd, "$q", search);
        using var reader = cmd.ExecuteReader(); var rows = new List<ReportRow>();
        while (reader.Read()) rows.Add(new(reader.GetString(0), reader.GetString(1), reader.GetString(2), reader.GetString(3), reader.GetString(4), $"{reader.GetDouble(5):0.###} {reader.GetString(6)}", 0, 0, 0, Convert.ToDecimal(reader.GetDouble(7), CultureInfo.InvariantCulture), Convert.ToDecimal(reader.GetDouble(8), CultureInfo.InvariantCulture), reader.GetString(6)));
        return rows;
    }
}
