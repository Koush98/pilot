using Pilot.Local;
using Xunit;

namespace Pilot.Local.Tests;

public sealed class GstWorkflowTests
{
    [Theory]
    [InlineData("19ABCDE1234F1Z5", "19", 900, 900, 0)]
    [InlineData("19ABCDE1234F1Z5", "27", 0, 0, 1800)]
    public void Sales_snapshot_tax_and_split_by_place_of_supply(string sellerGstin, string placeOfSupply, long expectedCgst, long expectedSgst, long expectedIgst)
    {
        var directory = Path.Combine(Path.GetTempPath(), "pilot-gst-" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(directory);
        try
        {
            var catalog = new LocalCatalog(Path.Combine(directory, "data.db")); catalog.Initialize();
            new ShopSettingsService(catalog).Save("Test Shop", "Address", "123", sellerGstin, true);
            catalog.Save(null, "Test wire", "W1", 100, 60, "", "Wire", "", "", "meter", "", "8544", "", "", "Electrical", "Wire", 1800, false);
            var item = Assert.Single(catalog.List()); new StockService(catalog).Opening(item.Id, 10);
            var saleId = new SalesService(catalog).Complete(Guid.NewGuid(), null, null, [new(item.Id, 1, 100)], 118, "cash", placeOfSupply);
            var receipt = new SalesService(catalog).Receipt(saleId);
            var line = Assert.Single(receipt.Lines);
            Assert.Equal(10000, line.TaxablePaise); Assert.Equal(1800, line.TaxPaise); Assert.Equal(expectedCgst, line.CgstPaise);
            Assert.Equal(expectedSgst, line.SgstPaise); Assert.Equal(expectedIgst, line.IgstPaise); Assert.Equal(11800, receipt.TotalPaise);

            catalog.Save(item.Id, item.Name, item.Sku, 100, 60, "", "Wire", "", "", "meter", "", "8544", "", "", "Electrical", "Wire", 500, false);
            var oldReceipt = new SalesService(catalog).Receipt(saleId);
            Assert.Equal(1800, Assert.Single(oldReceipt.Lines).TaxPaise);
        }
        finally { Directory.Delete(directory, recursive: true); }
    }

    [Theory]
    [InlineData("19ABCDE1234F1Z5", true)]
    [InlineData("99ABCDE1234F1Z5", false)]
    [InlineData("19ABCDE1234F1X5", false)]
    [InlineData("19abcde1234F1Z5", false)]
    [InlineData("19ABCDE1234F1Z", false)]
    public void Gstin_validation_checks_supported_state_and_shape(string gstin, bool expected)
        => Assert.Equal(expected, GstRegistration.IsPlausibleGstin(gstin));
}
