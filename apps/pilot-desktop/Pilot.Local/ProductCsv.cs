using System.Globalization;
using Microsoft.Data.Sqlite;

namespace Pilot.Local;

public sealed record CsvImportResult(int Imported, IReadOnlyList<string> Errors);

public sealed class ProductCsv(LocalCatalog catalog)
{
    private static string[] Parse(string line)
    {
        var cells = new List<string>(); var value = new System.Text.StringBuilder(); var quoted = false;
        for (var i = 0; i < line.Length; i++)
        {
            var ch = line[i];
            if (ch == '"' && quoted && i + 1 < line.Length && line[i + 1] == '"') { value.Append('"'); i++; }
            else if (ch == '"') quoted = !quoted;
            else if (ch == ',' && !quoted) { cells.Add(value.ToString()); value.Clear(); }
            else value.Append(ch);
        }
        if (quoted) throw new FormatException("Unclosed quotation mark.");
        cells.Add(value.ToString()); return cells.ToArray();
    }

    public CsvImportResult Import(string path)
    {
        if (!File.Exists(path)) throw new FileNotFoundException("CSV file not found.", path);
        var lines = File.ReadAllLines(path); if (lines.Length == 0) throw new FormatException("CSV is empty.");
        var headers = Parse(lines[0]).Select(x => x.Trim().TrimStart('\uFEFF').ToLowerInvariant()).ToArray();
        var required = new[] { "name", "sku", "selling_price", "buying_price" };
        if (required.Any(x => !headers.Contains(x))) throw new FormatException("CSV columns required: name, sku, selling_price, buying_price. Optional: brand, category, subcategory, type, specification, size, description, unit, barcode, hsn_code, gst_rate, price_includes_tax, opening_stock. Legacy company/category/model columns are also accepted.");
        int Index(string name) => Array.IndexOf(headers, name);
        var errors = new List<string>(); var imported = 0;
        for (var row = 1; row < lines.Length; row++)
        {
            if (string.IsNullOrWhiteSpace(lines[row])) continue;
            try
            {
                var cells = Parse(lines[row]); if (cells.Length != headers.Length) throw new FormatException("Column count does not match header.");
                string Get(string col) => cells[Index(col)].Trim();
                string Optional(string col, string fallback = "") => Index(col) < 0 ? fallback : Get(col);
                var brand = Optional("brand", Optional("company")); if (brand.Length == 0) brand = Optional("company");
                var type = Optional("type"); if (type.Length == 0) type = Optional("category");
                var category = Optional("category_name"); if (category.Length == 0) category = Optional("product_category");
                if (category.Length == 0 && Index("type") >= 0) category = Optional("category");
                var specification = Optional("specification", Optional("model")); if (specification.Length == 0) specification = Optional("model");
                if (!decimal.TryParse(Get("selling_price"), NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var selling) || !decimal.TryParse(Get("buying_price"), NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var buying)) throw new FormatException("Prices must be decimal numbers using a dot.");
                var openingText = Optional("opening_stock");
                if (openingText.Length > 0 && (!decimal.TryParse(openingText, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var opening) || opening < 0 || opening > 1_000_000_000m || opening != decimal.Round(opening, 3))) throw new FormatException("Opening stock must be zero or a positive quantity with up to three decimals.");
                var openingQuantity = openingText.Length == 0 ? 0m : decimal.Parse(openingText, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture);
                var gstRate = Optional("gst_rate");
                var rateBasisPoints = gstRate.Length == 0 ? 0 : GstCalculator.ToBasisPoints(decimal.Parse(gstRate, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture));
                var includesText = Optional("price_includes_tax");
                var includesTax = includesText.Length > 0 && bool.TryParse(includesText, out var includesParsed) && includesParsed;
                if (includesText.Length > 0 && !bool.TryParse(includesText, out _)) throw new FormatException("price_includes_tax must be true or false.");
                catalog.Save(null, Get("name"), Get("sku"), selling, buying, brand, type, specification, Optional("size"), Optional("unit", "piece"), Optional("barcode"), Optional("hsn_code"), "", Optional("description"), category, Optional("subcategory"), rateBasisPoints, includesTax); imported++;
                if (openingQuantity > 0)
                {
                    var product = catalog.List(Get("sku")).Single(x => string.Equals(x.Sku, Get("sku"), StringComparison.OrdinalIgnoreCase));
                    try { new StockService(catalog).Opening(product.Id, openingQuantity); }
                    catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or SqliteException or IOException) { errors.Add($"Row {row + 1}: item imported, but opening stock was not applied: {ex.Message}"); }
                }
            }
            catch (Exception ex) when (ex is FormatException or ArgumentException or SqliteException or OverflowException or IndexOutOfRangeException) { errors.Add($"Row {row + 1}: {ex.Message}"); }
        }
        return new(imported, errors);
    }
}
