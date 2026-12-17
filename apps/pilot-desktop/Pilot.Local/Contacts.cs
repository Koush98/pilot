namespace Pilot.Local;

public enum ContactKind { Customer, Supplier }
public sealed record Contact(long Id, string Name, string Phone, string Address, string Gstin);

public sealed class Contacts(LocalCatalog catalog)
{
    private static string Table(ContactKind kind) => kind switch { ContactKind.Customer => "customers", ContactKind.Supplier => "suppliers", _ => throw new ArgumentException("Invalid contact type.") };

    public IReadOnlyList<Contact> List(ContactKind kind, string? query = null)
    {
        using var db = catalog.Open(); using var cmd = db.CreateCommand();
        cmd.CommandText = $"SELECT id, name, COALESCE(phone,''), COALESCE(address,''), COALESCE(gstin,'') FROM {Table(kind)} WHERE is_active=1 AND (instr(lower(name),lower($q)) > 0 OR instr(COALESCE(phone,''),$q) > 0) ORDER BY name,id";
        cmd.Parameters.AddWithValue("$q", query?.Trim() ?? "");
        using var reader = cmd.ExecuteReader(); var result = new List<Contact>();
        while (reader.Read()) result.Add(new(reader.GetInt64(0), reader.GetString(1), reader.GetString(2), reader.GetString(3), reader.GetString(4)));
        return result;
    }

    public void Save(ContactKind kind, long? id, string name, string? phone, string? address, string? gstin)
    {
        name = name.Trim(); phone = phone?.Trim(); address = address?.Trim(); gstin = gstin?.Trim().ToUpperInvariant();
        if (name.Length is < 1 or > 180 || phone?.Length > 32 || address?.Length > 500 || gstin?.Length > 15 || (!string.IsNullOrEmpty(gstin) && !GstRegistration.IsPlausibleGstin(gstin)))
            throw new ArgumentException("Enter a name and valid contact details.");
        using var db = catalog.Open(); using var cmd = db.CreateCommand(); var table = Table(kind);
        cmd.CommandText = id is null
            ? $"INSERT INTO {table}(name,phone,address,gstin,created_at_utc,updated_at_utc) VALUES($name,$phone,$address,$gstin,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now'))"
            : $"UPDATE {table} SET name=$name,phone=$phone,address=$address,gstin=$gstin,updated_at_utc=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=$id AND is_active=1";
        if (id is not null) cmd.Parameters.AddWithValue("$id", id.Value);
        cmd.Parameters.AddWithValue("$name", name);
        cmd.Parameters.AddWithValue("$phone", string.IsNullOrEmpty(phone) ? DBNull.Value : phone);
        cmd.Parameters.AddWithValue("$address", string.IsNullOrEmpty(address) ? DBNull.Value : address);
        cmd.Parameters.AddWithValue("$gstin", string.IsNullOrEmpty(gstin) ? DBNull.Value : gstin);
        if (cmd.ExecuteNonQuery() != 1) throw new InvalidOperationException("Contact not found.");
    }
}
