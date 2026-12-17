using Pos.Domain.Liquor;
using Xunit;

namespace Pos.Domain.Tests;

public sealed class BottleQuantityTests
{
    // Source-derived vectors: frm_purchase.gridcalc line 4089, not exported legacy outputs.
    [Theory]
    [InlineData(12, 2, 3, 1, 28)]
    [InlineData(24, 1, 5, 2, 31)]
    [InlineData(12, 0, 13, 0, 13)]
    [InlineData(48, 0, 0, 4, 4)]
    public void Matches_visible_legacy_case_loose_free_expression(int pack, int cases, int loose, int free, int expected) => Assert.Equal(expected, BottleQuantity.Total(pack, cases, loose, free));

    [Fact]
    public void Split_matches_legacy_floor_and_remainder_and_rejects_fractional_bottles()
    {
        Assert.Equal((2m, 4m), BottleQuantity.Split(28, 12));
        Assert.Throws<ArgumentOutOfRangeException>(() => BottleQuantity.Split(1.5m, 12));
        Assert.Throws<ArgumentOutOfRangeException>(() => BottleQuantity.Total(0, 1, 0));
        Assert.Throws<ArgumentOutOfRangeException>(() => BottleQuantity.Total(12, -1, 0));
    }
}
