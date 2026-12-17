using Microsoft.Data.Sqlite;

namespace Pilot.Local;

public sealed record LedgerAccount(string Code, string Name, string AccountType, long DebitBalancePaise, long CreditBalancePaise)
{
    public string DebitDisplay => $"₹{DebitBalancePaise / 100m:N2}";
    public string CreditDisplay => $"₹{CreditBalancePaise / 100m:N2}";
}
public sealed record JournalView(string Date, string Source, string Reference, string Memo, long DebitsPaise, long CreditsPaise)
{
    public string DateDisplay => Date.Length >= 10 ? Date[..10] : Date;
    public string DebitsDisplay => $"₹{DebitsPaise / 100m:N2}";
    public string CreditsDisplay => $"₹{CreditsPaise / 100m:N2}";
}
public sealed record ProfitAndLoss(long SalesPaise, long CostOfGoodsSoldPaise, long OperatingExpensesPaise)
{
    public long GrossProfitPaise => SalesPaise - CostOfGoodsSoldPaise;
    public long NetProfitPaise => GrossProfitPaise - OperatingExpensesPaise;
}
public sealed record BalanceSheet(long AssetsPaise, long LiabilitiesPaise, long EquityPaise)
{
    public bool IsBalanced => AssetsPaise == checked(LiabilitiesPaise + EquityPaise);
}

internal sealed record PostingLine(string AccountCode, long DebitPaise, long CreditPaise);

internal static class JournalWriter
{
    public static void Post(SqliteConnection db, SqliteTransaction tx, string source, string reference, string occurredAt, string memo, params PostingLine[] lines)
    {
        if (lines.Length < 2 || lines.Any(x => x.DebitPaise < 0 || x.CreditPaise < 0 || (x.DebitPaise == 0) == (x.CreditPaise == 0))) throw new ArgumentException("A journal entry needs valid debit or credit lines.");
        var debits = lines.Aggregate(0L, (sum, x) => checked(sum + x.DebitPaise));
        var credits = lines.Aggregate(0L, (sum, x) => checked(sum + x.CreditPaise));
        if (debits <= 0 || debits != credits) throw new InvalidOperationException("Accounting entry is not balanced.");
        using var entry = db.CreateCommand(); entry.Transaction = tx;
        entry.CommandText = "INSERT INTO journal_entries(source_type,source_reference,occurred_at_utc,memo,created_at_utc) VALUES($source,$reference,$date,$memo,strftime('%Y-%m-%dT%H:%M:%fZ','now'))";
        entry.Parameters.AddWithValue("$source", source); entry.Parameters.AddWithValue("$reference", reference); entry.Parameters.AddWithValue("$date", occurredAt); entry.Parameters.AddWithValue("$memo", memo); entry.ExecuteNonQuery();
        using var idCommand = db.CreateCommand(); idCommand.Transaction = tx; idCommand.CommandText = "SELECT last_insert_rowid()"; var id = Convert.ToInt64(idCommand.ExecuteScalar(), System.Globalization.CultureInfo.InvariantCulture);
        foreach (var line in lines)
        {
            using var add = db.CreateCommand(); add.Transaction = tx;
            add.CommandText = "INSERT INTO journal_lines(journal_entry_id,account_id,debit_paise,credit_paise) SELECT $entry,id,$debit,$credit FROM accounts WHERE code=$code AND is_active=1";
            add.Parameters.AddWithValue("$entry", id); add.Parameters.AddWithValue("$debit", line.DebitPaise); add.Parameters.AddWithValue("$credit", line.CreditPaise); add.Parameters.AddWithValue("$code", line.AccountCode);
            if (add.ExecuteNonQuery() != 1) throw new InvalidOperationException($"Accounting account {line.AccountCode} is missing.");
        }
    }
}

public sealed class AccountingService(LocalCatalog catalog)
{
    public void RecordExpense(Guid commandId, string description, decimal amount, string method)
    {
        description = description.Trim();
        if (commandId == Guid.Empty || description.Length is < 1 or > 240 || amount <= 0 || amount > 9_999_999_999m || amount != decimal.Round(amount, 2) || method is not ("cash" or "upi" or "bank"))
            throw new ArgumentException("Enter an expense description, amount and valid payment method.");
        var paise = decimal.ToInt64(amount * 100); var cashCode = method == "cash" ? "1000" : "1010";
        var occurred = DateTime.UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", System.Globalization.CultureInfo.InvariantCulture);
        using var db = catalog.Open(); using var tx = db.BeginTransaction(deferred: false);
        JournalWriter.Post(db, tx, "expense", commandId.ToString("D"), occurred, description, new("5000", paise, 0), new(cashCode, 0, paise));
        tx.Commit();
    }

    public IReadOnlyList<LedgerAccount> TrialBalance()
    {
        using var db = catalog.Open(); using var cmd = db.CreateCommand();
        cmd.CommandText = "SELECT a.code,a.name,a.account_type,COALESCE(SUM(l.debit_paise),0)-COALESCE(SUM(l.credit_paise),0) FROM accounts a LEFT JOIN journal_lines l ON l.account_id=a.id WHERE a.is_active=1 GROUP BY a.id ORDER BY a.code";
        using var reader = cmd.ExecuteReader(); var rows = new List<LedgerAccount>();
        while (reader.Read())
        {
            var net = reader.GetInt64(3);
            rows.Add(new(reader.GetString(0), reader.GetString(1), reader.GetString(2), Math.Max(0, net), Math.Max(0, -net)));
        }
        return rows;
    }

    public ProfitAndLoss ProfitAndLossFor(DateOnly? from = null, DateOnly? through = null)
    {
        if (from is not null && through is not null && from > through) throw new ArgumentException("Start date must be on or before end date.");
        using var db = catalog.Open(); using var cmd = db.CreateCommand();
        cmd.CommandText = "SELECT a.code,COALESCE(SUM(l.debit_paise),0),COALESCE(SUM(l.credit_paise),0) FROM accounts a JOIN journal_lines l ON l.account_id=a.id JOIN journal_entries j ON j.id=l.journal_entry_id WHERE a.code IN ('4000','5000','5100') AND ($from IS NULL OR j.occurred_at_utc >= $from) AND ($before IS NULL OR j.occurred_at_utc < $before) GROUP BY a.code";
        cmd.Parameters.AddWithValue("$from", from is null ? DBNull.Value : from.Value.ToDateTime(TimeOnly.MinValue).ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture));
        cmd.Parameters.AddWithValue("$before", through is null ? DBNull.Value : through.Value.AddDays(1).ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture));
        using var reader = cmd.ExecuteReader(); long sales = 0, cogs = 0, expenses = 0;
        while (reader.Read())
        {
            var net = reader.GetInt64(2) - reader.GetInt64(1);
            switch (reader.GetString(0)) { case "4000": sales = net; break; case "5100": cogs = -net; break; case "5000": expenses = -net; break; }
        }
        return new(sales, cogs, expenses);
    }

    public BalanceSheet BalanceSheetAsOf()
    {
        using var db = catalog.Open(); using var cmd = db.CreateCommand();
        cmd.CommandText = "SELECT a.account_type,a.code,COALESCE(SUM(l.debit_paise),0)-COALESCE(SUM(l.credit_paise),0) FROM accounts a LEFT JOIN journal_lines l ON l.account_id=a.id WHERE a.account_type IN ('asset','liability','equity') GROUP BY a.id";
        using var reader = cmd.ExecuteReader(); long assets = 0, liabilities = 0, equity = 0;
        while (reader.Read())
        {
            var net = reader.GetInt64(2);
            switch (reader.GetString(0))
            {
                case "asset": assets = checked(assets + net); break;
                case "liability": liabilities = checked(liabilities - net); break;
                case "equity": equity = checked(equity - net); break;
            }
        }
        var retainedEarnings = ProfitAndLossFor().NetProfitPaise;
        return new(assets, liabilities, checked(equity + retainedEarnings));
    }

    public IReadOnlyList<JournalView> RecentJournal(int limit = 500)
    {
        if (limit is < 1 or > 5000) throw new ArgumentOutOfRangeException(nameof(limit));
        using var db = catalog.Open(); using var cmd = db.CreateCommand();
        cmd.CommandText = "SELECT j.occurred_at_utc,j.source_type,j.source_reference,j.memo,COALESCE(SUM(l.debit_paise),0),COALESCE(SUM(l.credit_paise),0) FROM journal_entries j JOIN journal_lines l ON l.journal_entry_id=j.id GROUP BY j.id ORDER BY j.id DESC LIMIT $limit";
        cmd.Parameters.AddWithValue("$limit", limit); using var reader = cmd.ExecuteReader(); var rows = new List<JournalView>();
        while (reader.Read()) rows.Add(new(reader.GetString(0), reader.GetString(1), reader.GetString(2), reader.GetString(3), reader.GetInt64(4), reader.GetInt64(5)));
        return rows;
    }
}
