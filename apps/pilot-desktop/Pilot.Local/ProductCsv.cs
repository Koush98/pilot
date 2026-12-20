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
        var lines = File.ReadAllLines(path);
        if (lines.Length == 0) throw new FormatException("CSV is empty.");

        var headers = Parse(lines[0]).Select(x => x.Trim().TrimStart('\uFEFF').ToLowerInvariant()).ToArray();
        bool HasAny(params string[] names) => names.Any(name => headers.Contains(name));
        if (!headers.Contains("name") || !HasAny("selling_price", "selling") || !HasAny("buying_price", "buying"))
            throw new FormatException("CSV columns required: name, buying (or buying_price), selling (or selling_price). SKU is optional and will be generated when blank. Optional: category, brand, size, type, description, gst/gst_rate, unit, barcode, hsn_code, price_includes_tax, opening_stock and other existing item fields.");

        int Index(string name) => Array.IndexOf(headers, name);
        string Get(string[] cells, params string[] names)
        {
            foreach (var name in names)
            {
                var index = Index(name);
                if (index >= 0) return cells[index].Trim();
            }
            return "";
        }

        var errors = new List<string>();
        var imported = 0;
        for (var row = 1; row < lines.Length; row++)
        {
            if (string.IsNullOrWhiteSpace(lines[row])) continue;
            try
            {
                var cells = Parse(lines[row]);
                if (cells.Length != headers.Length) throw new FormatException("Column count does not match header.");

                string Optional(string name, string fallback = "") => Index(name) < 0 ? fallback : Get(cells, name);
                var name = Get(cells, "name");
                var sku = Get(cells, "sku");
                if (string.IsNullOrWhiteSpace(sku))
                    sku = "AUTO-" + Guid.NewGuid().ToString("N").ToUpperInvariant();

                var brand = Get(cells, "brand");
                if (brand.Length == 0) brand = Get(cells, "company");

                // The screen's Category and Type are separate fields. Preserve legacy
                // CSVs where "category" was historically used as the product type.
                var type = Get(cells, "type");
                var category = Get(cells, "category_name", "product_category");
                if (category.Length == 0 && Index("type") >= 0)
                    category = Get(cells, "category");
                if (type.Length == 0 && Index("type") < 0)
                    type = Get(cells, "category");

                var specification = Get(cells, "specification", "model");
                var sellingText = Get(cells, "selling_price", "selling");
                var buyingText = Get(cells, "buying_price", "buying");
                if (!decimal.TryParse(sellingText, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var selling) ||
                    !decimal.TryParse(buyingText, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var buying))
                    throw new FormatException("Buying and Selling prices must be decimal numbers using a dot.");

                var openingText = Optional("opening_stock");
                if (openingText.Length > 0 &&
                    (!decimal.TryParse(openingText, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var opening) ||
                     opening < 0 || opening > 1_000_000_000m || opening != decimal.Round(opening, 3)))
                    throw new FormatException("Opening stock must be zero or a positive quantity with up to three decimals.");
                var openingQuantity = openingText.Length == 0 ? 0m : decimal.Parse(openingText, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture);

                var unit = Optional("unit", "piece");\n                if (unit.Length == 0) unit = "pc";\n\n                var gstRate = Get(cells, "gst_rate", "gst");
                var rateBasisPoints = gstRate.Length == 0 ? 0 :
                    GstCalculator.ToBasisPoints(decimal.Parse(gstRate.TrimEnd('%'), NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture));

                var includesText = Optional("price_includes_tax");
                var includesTax = includesText.Length > 0 && bool.TryParse(includesText, out var includesParsed) && includesParsed;
                if (includesText.Length > 0 && !bool.TryParse(includesText, out _))
                    throw new FormatException("price_includes_tax must be true or false.");

                catalog.Save(null, name, sku, selling, buying, brand, type, specification,
                    Optional("size"), unit, Optional("barcode"), Optional("hsn_code"), "",
                    Optional("description"), category, Optional("subcategory"), rateBasisPoints, includesTax);
                imported++;

                if (openingQuantity > 0)
                {
                    var product = catalog.List(sku).Single(x => string.Equals(x.Sku, sku, StringComparison.OrdinalIgnoreCase));
                    try { new StockService(catalog).Opening(product.Id, openingQuantity); }
                    catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or SqliteException or IOException)
                    {
                        errors.Add($"Row {row + 1}: item imported, but opening stock was not applied: {ex.Message}");
                    }
                }
            }
            catch (Exception ex) when (ex is FormatException or ArgumentException or SqliteException or OverflowException or IndexOutOfRangeException)
            {
                errors.Add($"Row {row + 1}: {ex.Message}");
            }
        }
        return new(imported, errors);
    }
}
