using Microsoft.Data.Sqlite;

namespace Pilot.Local;

public sealed record PurchaseDue(long PurchaseId, string InvoiceNumber, string Date, string SupplierName, long TotalPaise, long PaidPaise, long DuePaise);
public sealed record SupplierBalance(long SupplierId, string Name, long PurchasePaise, long PaidPaise, long DuePaise)
{
    public string PurchaseDisplay => (PurchasePaise / 100m).ToString("N2", System.Globalization.CultureInfo.GetCultureInfo("en-IN"));
    public string PaidDisplay => (PaidPaise / 100m).ToString("N2", System.Globalization.CultureInfo.GetCultureInfo("en-IN"));
    public string DueDisplay => (DuePaise / 100m).ToString("N2", System.Globalization.CultureInfo.GetCultureInfo("en-IN"));
}

public sealed class SupplierAccounts(LocalCatalog catalog)
{
    public void RecordPayment(Guid commandId, long supplierId, long? purchaseId, decimal amount, string method, string? notes = null)
    {
        if (commandId == Guid.Empty || amount <= 0 || amount > 9_999_999_999m || amount != decimal.Round(amount, 2) || method is not ("cash" or "upi" or "bank")) throw new ArgumentException("Enter a valid amount and payment method.");
        using var db = catalog.Open(); using var tx = db.BeginTransaction(deferred: false);
        using var cmd = db.CreateCommand(); cmd.Transaction = tx; cmd.CommandText = "INSERT INTO supplier_payments(command_id,supplier_id,purchase_id,amount_paise,method,paid_at_utc,notes,created_at_utc) VALUES($command,$supplier,$purchase,$amount,$method,strftime('%Y-%m-%dT%H:%M:%fZ','now'),$notes,strftime('%Y-%m-%dT%H:%M:%fZ','now'))";
        cmd.Parameters.AddWithValue("$command", commandId.ToString("D")); cmd.Parameters.AddWithValue("$supplier", supplierId); cmd.Parameters.AddWithValue("$purchase", purchaseId is null ? DBNull.Value : purchaseId.Value); cmd.Parameters.AddWithValue("$amount", decimal.ToInt64(amount * 100)); cmd.Parameters.AddWithValue("$method", method); cmd.Parameters.AddWithValue("$notes", (object?)notes?.Trim() ?? DBNull.Value); cmd.ExecuteNonQuery();
        if (purchaseId is not null)
        {
            using var update = db.CreateCommand(); update.Transaction = tx; update.CommandText = "UPDATE purchases SET paid_paise=paid_paise+$amount WHERE id=$purchase AND supplier_id=$supplier"; update.Parameters.AddWithValue("$amount", decimal.ToInt64(amount * 100)); update.Parameters.AddWithValue("$purchase", purchaseId.Value); update.Parameters.AddWithValue("$supplier", supplierId);
            if (update.ExecuteNonQuery() != 1) throw new ArgumentException("Purchase invoice not found for this supplier.");
        }
        var cashCode = method == "cash" ? "1000" : "1010";
        var date = DateTime.UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", System.Globalization.CultureInfo.InvariantCulture);
        JournalWriter.Post(db, tx, "supplier-payment", commandId.ToString("D"), date, "Payment to supplier " + supplierId, new("2000", decimal.ToInt64(amount * 100), 0), new(cashCode, 0, decimal.ToInt64(amount * 100)));
        tx.Commit();
    }

    public IReadOnlyList<SupplierBalance> Balances(string? search = null)
    {
        using var db = catalog.Open(); using var cmd = db.CreateCommand(); cmd.CommandText = "SELECT s.id,s.name,COALESCE(SUM(p.total_paise),0),COALESCE(SUM(p.paid_paise),0),COALESCE(SUM(p.total_paise-p.paid_paise),0) FROM suppliers s LEFT JOIN purchases p ON p.supplier_id=s.id WHERE s.is_active=1 AND instr(lower(s.name),lower($q))>0 GROUP BY s.id ORDER BY s.name"; cmd.Parameters.AddWithValue("$q", search?.Trim() ?? "");
        using var r = cmd.ExecuteReader(); var list = new List<SupplierBalance>(); while (r.Read()) list.Add(new(r.GetInt64(0), r.GetString(1), r.GetInt64(2), r.GetInt64(3), r.GetInt64(4))); return list;
    }

    public IReadOnlyList<PurchaseDue> DueInvoices(long? supplierId = null)
    {
        using var db = catalog.Open(); using var cmd = db.CreateCommand(); cmd.CommandText = "SELECT id,invoice_number,invoice_date,supplier_name_snapshot,total_paise,paid_paise,total_paise-paid_paise FROM purchases WHERE total_paise>paid_paise AND ($supplier IS NULL OR supplier_id=$supplier) ORDER BY invoice_date,id"; cmd.Parameters.AddWithValue("$supplier", supplierId is null ? DBNull.Value : supplierId.Value);
        using var r = cmd.ExecuteReader(); var list = new List<PurchaseDue>(); while (r.Read()) list.Add(new(r.GetInt64(0),r.GetString(1),r.GetString(2),r.GetString(3),r.GetInt64(4),r.GetInt64(5),r.GetInt64(6))); return list;
    }
}
