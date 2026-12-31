using Pos.Domain.Hardware;
using Xunit;

namespace Pos.Domain.Tests;

public sealed class HardwareUnitConversionTests
{
    [Fact]
    public void CoilAndLooseMetresShareBaseStock()
    {
        Assert.Equal(775m, UnitConversion.ToBase(10m, 90m, 3, true) - UnitConversion.ToBase(125m, 1m, 3));
    }

    [Fact]
    public void FeetConvertExactlyToMetres()
    {
        Assert.Equal(3.048m, UnitConversion.ToBase(10m, 0.3048m, 6));
    }

    [Fact]
    public void FractionalPackagesAreRejected()
    {
        Assert.Throws<ArgumentException>(() => UnitConversion.ToBase(1.5m, 90m, 3, true));
    }

    [Fact]
    public void UnrepresentableStockIsRejected()
    {
        Assert.Throws<ArgumentException>(() => UnitConversion.ToBase(1m, 0.3048m, 2));
    }

    [Fact]
    public void ZeroFactorIsRejected()
    {
        Assert.Throws<ArgumentOutOfRangeException>(() => UnitConversion.ToBase(1m, 0m, 3));
    }

    [Fact]
    public void LineAmountRoundsToPaise()
    {
        Assert.Equal(10.01m, UnitConversion.LineAmount(1m, 10.005m));
    }
}
