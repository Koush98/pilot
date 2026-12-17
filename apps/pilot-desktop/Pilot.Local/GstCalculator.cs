using System.Globalization;

namespace Pilot.Local;

public sealed record IndianState(string Code, string Name);

public static class GstRegistration
{
    public static readonly IReadOnlyList<IndianState> States = new IndianState[]
    {
        new("01", "Jammu and Kashmir"), new("02", "Himachal Pradesh"), new("03", "Punjab"), new("04", "Chandigarh"),
        new("05", "Uttarakhand"), new("06", "Haryana"), new("07", "Delhi"), new("08", "Rajasthan"),
        new("09", "Uttar Pradesh"), new("10", "Bihar"), new("11", "Sikkim"), new("12", "Arunachal Pradesh"),
        new("13", "Nagaland"), new("14", "Manipur"), new("15", "Mizoram"), new("16", "Tripura"),
        new("17", "Meghalaya"), new("18", "Assam"), new("19", "West Bengal"), new("20", "Jharkhand"),
        new("21", "Odisha"), new("22", "Chhattisgarh"), new("23", "Madhya Pradesh"), new("24", "Gujarat"),
        new("26", "Dadra and Nagar Haveli and Daman and Diu"), new("27", "Maharashtra"), new("28", "Andhra Pradesh"),
        new("29", "Karnataka"), new("30", "Goa"), new("31", "Lakshadweep"), new("32", "Kerala"),
        new("33", "Tamil Nadu"), new("34", "Puducherry"), new("35", "Andaman and Nicobar Islands"),
        new("36", "Telangana"), new("37", "Andhra Pradesh (new state code)"), new("38", "Ladakh"), new("97", "Other Territory")
    };

    public static string? StateCodeFromGstin(string? gstin)
    {
        if (!IsPlausibleGstin(gstin)) return null;
        var code = gstin![..2];
        return States.Any(x => x.Code == code) ? code : null;
    }

    // Checks the GSTIN structure and state prefix. The final checksum is not
    // recomputed here; registration and tax applicability still need review.
    public static bool IsPlausibleGstin(string? gstin)
    {
        if (gstin is null || gstin.Length != 15) return false;
        if (!char.IsAsciiDigit(gstin[0]) || !char.IsAsciiDigit(gstin[1])) return false;
        for (var i = 2; i <= 6; i++) if (gstin[i] is < 'A' or > 'Z') return false;
        for (var i = 7; i <= 10; i++) if (!char.IsAsciiDigit(gstin[i])) return false;
        if (gstin[11] is < 'A' or > 'Z') return false;
        if (!(gstin[12] is >= '0' and <= '9' or >= 'A' and <= 'Z')) return false;
        if (gstin[13] != 'Z') return false;
        if (!(gstin[14] is >= '0' and <= '9' or >= 'A' and <= 'Z')) return false;
        return States.Any(x => x.Code == gstin[..2]);
    }
}

public sealed record GstCalculation(long TaxablePaise, long TaxPaise, long CgstPaise, long SgstPaise, long IgstPaise, long TotalPaise);

public static class GstCalculator
{
    public static int ToBasisPoints(decimal percent)
    {
        if (percent < 0 || percent > 100 || percent != decimal.Round(percent, 2)) throw new ArgumentException("GST rate must be between 0% and 100%, with up to two decimals.");
        return decimal.ToInt32(percent * 100m);
    }

    public static GstCalculation Calculate(decimal quantity, decimal unitPrice, int rateBasisPoints, bool priceIncludesTax, bool interstate)
    {
        if (quantity <= 0 || unitPrice < 0 || rateBasisPoints is < 0 or > 10000) throw new ArgumentException("Invalid quantity, price, or GST rate.");
        var enteredPaise = decimal.ToInt64(decimal.Round(quantity * unitPrice * 100m, 0, MidpointRounding.AwayFromZero));
        long taxable; long tax; long total;
        if (priceIncludesTax && rateBasisPoints > 0)
        {
            total = enteredPaise;
            tax = decimal.ToInt64(decimal.Round((decimal)total * rateBasisPoints / (10000m + rateBasisPoints), 0, MidpointRounding.AwayFromZero));
            taxable = total - tax;
        }
        else
        {
            taxable = enteredPaise;
            tax = decimal.ToInt64(decimal.Round((decimal)taxable * rateBasisPoints / 10000m, 0, MidpointRounding.AwayFromZero));
            total = checked(taxable + tax);
        }
        if (interstate) return new(taxable, tax, 0, 0, tax, total);
        var cgst = tax / 2;
        return new(taxable, tax, cgst, tax - cgst, 0, total);
    }

    public static string FormatRate(int basisPoints) => (basisPoints / 100m).ToString("0.##", CultureInfo.InvariantCulture);
}
