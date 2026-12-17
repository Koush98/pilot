using Microsoft.Data.Sqlite;

namespace Pilot.Local;

public sealed record ShopSettings(string ShopName, string Address, string Phone, string Gstin, bool ShowBillPaymentDetails);

public sealed class ShopSettingsService(LocalCatalog catalog)
{
    public ShopSettings Get()
    {
        using var db = catalog.Open(); using var cmd = db.CreateCommand();
        cmd.CommandText = "SELECT shop_name,COALESCE(address,''),COALESCE(phone,''),COALESCE(gstin,''),show_bill_payment_details FROM shop_settings WHERE id=1";
        using var reader = cmd.ExecuteReader();
        return reader.Read()
            ? new(reader.GetString(0), reader.GetString(1), reader.GetString(2), reader.GetString(3), reader.GetInt64(4) == 1)
            : new("", "", "", "", true);
    }

    public void Save(string shopName, string address, string phone, string gstin, bool showBillPaymentDetails)
    {
        shopName = shopName.Trim(); address = address.Trim(); phone = phone.Trim(); gstin = gstin.Trim().ToUpperInvariant();
        if (shopName.Length is < 1 or > 160 || address.Length > 500 || phone.Length > 32 || gstin.Length > 15 || (gstin.Length > 0 && !GstRegistration.IsPlausibleGstin(gstin)))
            throw new ArgumentException("Enter a business name and keep address, phone, and GSTIN within their field limits.");
        using var db = catalog.Open(); using var cmd = db.CreateCommand();
        cmd.CommandText = "INSERT INTO shop_settings(id,shop_name,address,phone,gstin,show_bill_payment_details,updated_at_utc) VALUES(1,$name,$address,$phone,$gstin,$payments,strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(id) DO UPDATE SET shop_name=excluded.shop_name,address=excluded.address,phone=excluded.phone,gstin=excluded.gstin,show_bill_payment_details=excluded.show_bill_payment_details,updated_at_utc=excluded.updated_at_utc";
        cmd.Parameters.AddWithValue("$name", shopName); cmd.Parameters.AddWithValue("$address", string.IsNullOrEmpty(address) ? DBNull.Value : address);
        cmd.Parameters.AddWithValue("$phone", string.IsNullOrEmpty(phone) ? DBNull.Value : phone); cmd.Parameters.AddWithValue("$gstin", string.IsNullOrEmpty(gstin) ? DBNull.Value : gstin);
        cmd.Parameters.AddWithValue("$payments", showBillPaymentDetails ? 1 : 0); cmd.ExecuteNonQuery();
    }
}
