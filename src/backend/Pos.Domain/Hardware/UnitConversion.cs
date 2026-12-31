namespace Pos.Domain.Hardware;

/// <summary>Pure conversion rules. Persistence and authorization belong to the application layer.</summary>
public static class UnitConversion
{
    public static decimal ToBase(decimal quantity, decimal factor, int scale, bool wholeUnits = false)
    {
        if (quantity <= 0 || factor <= 0) throw new ArgumentOutOfRangeException(nameof(quantity), "Quantity and conversion factor must be positive.");
        if (scale < 0 || scale > 6) throw new ArgumentOutOfRangeException(nameof(scale));
        if (wholeUnits && quantity != decimal.Truncate(quantity)) throw new ArgumentException("Whole packages required.", nameof(quantity));
        decimal result = checked(quantity * factor);
        if (result != decimal.Round(result, scale)) throw new ArgumentException("Quantity cannot be represented exactly in the stock unit.", nameof(quantity));
        return result;
    }

    public static decimal LineAmount(decimal quantity, decimal unitPrice)
    {
        if (quantity <= 0) throw new ArgumentOutOfRangeException(nameof(quantity));
        if (unitPrice < 0) throw new ArgumentOutOfRangeException(nameof(unitPrice));
        return decimal.Round(checked(quantity * unitPrice), 2, MidpointRounding.AwayFromZero);
    }
}
