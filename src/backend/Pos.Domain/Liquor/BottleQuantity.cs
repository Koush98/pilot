namespace Pos.Domain.Liquor;

public static class BottleQuantity
{
    public static decimal Total(int packSize, int cases, int loose, int free = 0)
    {
        if (packSize is < 1 or > 1000 || cases is < 0 or > 1000000 || loose is < 0 or > 1000000 || free is < 0 or > 1000000)
            throw new ArgumentOutOfRangeException(nameof(cases), "Invalid case/bottle quantity.");
        return (decimal)cases * packSize + loose + free;
    }

    public static (decimal Cases, decimal Loose) Split(decimal bottles, int packSize)
    {
        if (packSize <= 0 || bottles < 0 || bottles != decimal.Truncate(bottles)) throw new ArgumentOutOfRangeException(nameof(bottles));
        return (decimal.Floor(bottles / packSize), bottles % packSize);
    }
}
