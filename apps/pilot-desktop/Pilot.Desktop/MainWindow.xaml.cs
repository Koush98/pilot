using System.Globalization;
using System.IO;
using System.Windows;
using Microsoft.Data.Sqlite;
using Microsoft.Win32;
using Pilot.Local;
using System.Windows.Documents;

namespace Pilot.Desktop;

public partial class MainWindow : Window
{
    private readonly LocalCatalog catalog;
    private readonly ShopSettingsService shopSettings;
    private bool ready;
    private long? editingItem;
    private long? latestSavedSaleId;
    private Contact? editingContact;
    private readonly List<(LocalProduct Product, decimal Quantity, decimal UnitPrice)> draftLines = [];
    private readonly List<(LocalProduct Product, decimal Quantity, decimal UnitCost, int TaxRate, bool PriceIncludesTax, bool InputTaxCreditEligible)> purchaseLines = [];
    private System.Windows.Threading.DispatcherTimer? backupTimer;
    private bool updatingSaleFilters;
    private bool updatingSalePicker;
    private ContactKind Kind => ContactKindBox.SelectedIndex == 1 ? ContactKind.Supplier : ContactKind.Customer;
    public MainWindow()
    {
        InitializeComponent();
        catalog = new LocalCatalog(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Pilot", "DevelopmentPreview", "catalog.db")); shopSettings = new ShopSettingsService(catalog);
        try { catalog.Initialize(); ready = true; LoadShopSettings(); SalePlaceOfSupply.ItemsSource = GstRegistration.States; RefreshPlaceOfSupply(); PurchaseDate.SelectedDate = DateTime.Today; RefreshProducts(); RefreshContacts(); RefreshStock(); RefreshSales(); RefreshBillingPickers(); RefreshSupplierAccounts_Click(this, new RoutedEventArgs()); DailyBackup(); backupTimer = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromHours(4) }; backupTimer.Tick += (_, _) => DailyBackup(); backupTimer.Start(); StatusText.Text = "Local data is on this computer. Backups run at launch and every four hours on this computer; keep a separate-drive backup too."; UpdateBillSummary(); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or SqliteException or InvalidOperationException) { StatusText.Text = $"Could not open preview data: {ex.Message}"; }
    }
    private void RefreshProducts()
    {
        var products = catalog.List(ItemSearch.Text).ToArray(); ProductsGrid.ItemsSource = products;
        ProductsEmpty.Visibility = products.Length == 0 ? Visibility.Visible : Visibility.Collapsed;
        ProductsEmpty.Text = string.IsNullOrWhiteSpace(ItemSearch.Text) ? "No items yet. Add an item above or import a CSV catalog." : "No items match this search. Try a code, brand, rating, or barcode.";
    }
    private void Add_Click(object sender, RoutedEventArgs e)
    {
        if (!ready) return;
        if (!decimal.TryParse(PriceInput.Text, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var price)) { StatusText.Text = "Enter a price such as 125.50."; return; }
        if (!decimal.TryParse(BuyingPriceInput.Text, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var buyingPrice)) { StatusText.Text = "Enter a buying price such as 100.00."; return; }
        if (!decimal.TryParse(TaxRateInput.Text, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var taxRate)) { StatusText.Text = "Enter a GST rate such as 5 or 18."; TaxRateInput.Focus(); TaxRateInput.SelectAll(); return; }
        try { var rateBasisPoints = GstCalculator.ToBasisPoints(taxRate); catalog.Save(editingItem, NameInput.Text, SkuInput.Text, price, buyingPrice, BrandInput.Text, CategoryInput.Text, ModelInput.Text, SizeInput.Text, UnitInput.Text, BarcodeInput.Text, HsnInput.Text, "", DescriptionInput.Text, ProductCategoryInput.Text, SubcategoryInput.Text, rateBasisPoints, PriceIncludesTaxInput.IsChecked == true); RefreshProducts(); RefreshBillingPickers(); ClearItem(); NameInput.Focus(); StatusText.Text = "Item saved."; }
        catch (SqliteException ex) when (ex.SqliteErrorCode == 19) { StatusText.Text = "Item code already exists, or an item field is invalid."; }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or IOException or UnauthorizedAccessException or SqliteException) { StatusText.Text = $"Could not save item: {ex.Message}"; }
    }
    private void ClearItem() { editingItem = null; ItemFormTitle.Text = "Add an item"; NameInput.Clear(); SkuInput.Clear(); BrandInput.Clear(); CategoryInput.Clear(); ProductCategoryInput.Clear(); SubcategoryInput.Clear(); ModelInput.Clear(); SizeInput.Clear(); DescriptionInput.Clear(); UnitInput.Text = "piece"; BarcodeInput.Clear(); HsnInput.Clear(); PriceInput.Clear(); BuyingPriceInput.Text = "0"; TaxRateInput.Text = "0"; PriceIncludesTaxInput.IsChecked = false; }
    private void CancelItem_Click(object sender, RoutedEventArgs e) => ClearItem();
    private void EditItem_Click(object sender, RoutedEventArgs e)
    {
        if (ProductsGrid.SelectedItem is not LocalProduct item) { StatusText.Text = "Select an item to edit."; return; }
        editingItem = item.Id; ItemFormTitle.Text = "Edit item"; NameInput.Text = item.Name; SkuInput.Text = item.Sku; BrandInput.Text = item.Brand; CategoryInput.Text = item.Category; ProductCategoryInput.Text = item.ProductCategory; SubcategoryInput.Text = item.Subcategory; ModelInput.Text = item.Model; SizeInput.Text = item.Size; DescriptionInput.Text = item.Description; UnitInput.Text = item.Unit; BarcodeInput.Text = item.Barcode; HsnInput.Text = item.HsnCode; PriceInput.Text = item.PriceDisplay; BuyingPriceInput.Text = item.BuyingPriceDisplay; TaxRateInput.Text = item.TaxRateDisplay; PriceIncludesTaxInput.IsChecked = item.PriceIncludesTax; StatusText.Text = "Edit the fields and save.";
    }
    private void ItemSearch_Changed(object sender, System.Windows.Controls.TextChangedEventArgs e) { if (ready) RefreshProducts(); }
    private void RefreshContacts()
    {
        if (!ready || ContactsGrid is null) return;
        var contacts = new Contacts(catalog).List(Kind, ContactSearch.Text).ToArray(); ContactsGrid.ItemsSource = contacts;
        ContactsEmpty.Visibility = contacts.Length == 0 ? Visibility.Visible : Visibility.Collapsed;
        ContactsEmpty.Text = string.IsNullOrWhiteSpace(ContactSearch.Text) ? $"No {Kind.ToString().ToLowerInvariant()} records yet. Add the first one here." : "No contacts match this search.";
        if (ReportCustomer is not null) RefreshReportFilters();
    }
    private void RefreshContacts_Click(object sender, RoutedEventArgs e) => RefreshContacts();
    private void ContactsSelection_Changed(object sender, System.Windows.Controls.SelectionChangedEventArgs e) { }
    private void ContactKind_Changed(object sender, System.Windows.Controls.SelectionChangedEventArgs e) { if (!ready) return; ClearContact(); RefreshContacts(); }
    private void ContactSearch_Changed(object sender, System.Windows.Controls.TextChangedEventArgs e) { if (ready) RefreshContacts(); }
    private void ClearContact() { editingContact = null; ContactName.Clear(); ContactPhone.Clear(); ContactGstin.Clear(); }
    private void CancelContact_Click(object sender, RoutedEventArgs e) => ClearContact();
    private void EditContact_Click(object sender, RoutedEventArgs e)
    {
        if (ContactsGrid.SelectedItem is not Contact contact) { ContactStatus.Text = "Select a customer or supplier to edit."; return; }
        editingContact = contact; ContactName.Text = contact.Name; ContactPhone.Text = contact.Phone; ContactGstin.Text = contact.Gstin; ContactStatus.Text = "Editing selected record.";
    }
    private void SaveContact_Click(object sender, RoutedEventArgs e)
    {
        if (!ready) return;
        try { new Contacts(catalog).Save(Kind, editingContact?.Id, ContactName.Text, ContactPhone.Text, editingContact?.Address, ContactGstin.Text); ClearContact(); RefreshContacts(); RefreshBillingPickers(); ContactStatus.Text = "Saved."; ContactName.Focus(); }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or IOException or UnauthorizedAccessException or SqliteException) { ContactStatus.Text = $"Could not save: {ex.Message}"; }
    }
    private void RefreshStock()
    {
        if (!ready) return;
        var selected = (StockProduct.SelectedItem as LocalProduct)?.Id;
        var products = catalog.List().ToArray(); StockProduct.ItemsSource = products; PurchaseLineProduct.ItemsSource = products;
        StockProduct.SelectedItem = products.FirstOrDefault(x => x.Id == selected);
        if (PurchaseLineProduct.SelectedItem is null) PurchaseLineProduct.SelectedIndex = products.Length > 0 ? 0 : -1;
        PurchaseSupplier.ItemsSource = new Contacts(catalog).List(ContactKind.Supplier);
        RefreshProducts();
        RefreshBillingPickers();
        if (ReportProduct is not null) RefreshReportFilters();
    }
    private void RefreshStock_Click(object sender, RoutedEventArgs e) => RefreshStock();
    private void StockProduct_Changed(object sender, System.Windows.Controls.SelectionChangedEventArgs e)
    {
        if (!ready || StockProduct.SelectedItem is not LocalProduct item) return;
        StockStatus.Text = $"{item.PickerLabel} · available stock: {new StockService(catalog).Balance(item.Id):0.###} {item.Unit}";
    }
    private void Opening_Click(object sender, RoutedEventArgs e)
    {
        if (!ready || StockProduct.SelectedItem is not LocalProduct item) { StockStatus.Text = "Select an item."; return; }
        if (!decimal.TryParse(OpeningQuantity.Text, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var quantity)) { StockStatus.Text = "Enter a valid quantity."; return; }
        try { new StockService(catalog).Opening(item.Id, quantity); OpeningQuantity.Clear(); StockStatus.Text = $"Opening stock saved. Available: {new StockService(catalog).Balance(item.Id):0.###} {item.Unit}."; OpeningQuantity.Focus(); RefreshStock(); }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or SqliteException or IOException) { StockStatus.Text = $"Could not save: {ex.Message}"; }
    }
    private void Purchase_Click(object sender, RoutedEventArgs e)
    {
        if (!ready || PurchaseSupplier.SelectedItem is not Contact supplier || PurchaseDate.SelectedDate is not DateTime date) { StockStatus.Text = "Select a supplier and invoice date."; return; }
        if (purchaseLines.Count == 0) { StockStatus.Text = "Add at least one item line before saving the purchase."; return; }
        try { new StockService(catalog).Purchase(Guid.NewGuid(), supplier.Id, PurchaseInvoice.Text, DateOnly.FromDateTime(date), purchaseLines.Select(x => new PurchaseLine(x.Product.Id, x.Quantity, x.UnitCost, x.TaxRate, x.PriceIncludesTax, x.InputTaxCreditEligible)).ToArray()); purchaseLines.Clear(); PurchaseLinesGrid.ItemsSource = null; PurchaseInvoice.Clear(); PurchaseQuantity.Clear(); PurchaseStatus.Text = "Purchase invoice saved with supplier tax snapshots."; RefreshStock(); RefreshSupplierAccounts_Click(sender, e); }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or SqliteException or IOException or OverflowException) { StockStatus.Text = $"Could not save: {ex.Message}"; }
    }

    private void AddPurchaseLine_Click(object sender, RoutedEventArgs e)
    {
        if (PurchaseLineProduct.SelectedItem is not LocalProduct product || !decimal.TryParse(PurchaseQuantity.Text, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var qty) || qty <= 0 || !decimal.TryParse(PurchaseCost.Text, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var cost) || cost <= 0 || !decimal.TryParse(PurchaseTaxRate.Text, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var taxRate))
        { StockStatus.Text = "Select an item and enter a valid quantity, cost, and GST rate."; return; }
        int taxBasisPoints; try { taxBasisPoints = GstCalculator.ToBasisPoints(taxRate); } catch (ArgumentException ex) { StockStatus.Text = ex.Message; PurchaseTaxRate.Focus(); return; }
        if (purchaseLines.Any(x => x.Product.Id == product.Id)) { StockStatus.Text = "This item is already on the invoice."; return; }
        purchaseLines.Add((product, qty, cost, taxBasisPoints, PurchasePriceIncludesTax.IsChecked == true, PurchaseInputTaxCreditEligible.IsChecked == true)); RefreshPurchaseLines(); PurchaseQuantity.Clear(); PurchaseStatus.Text = $"{purchaseLines.Count} invoice line(s) ready."; PurchaseLineProduct.Focus();
    }
    private void RemovePurchaseLine_Click(object sender, RoutedEventArgs e)
    {
        if (PurchaseLinesGrid.SelectedIndex < 0 || PurchaseLinesGrid.SelectedIndex >= purchaseLines.Count) { StockStatus.Text = "Select a purchase line to remove."; return; }
        purchaseLines.RemoveAt(PurchaseLinesGrid.SelectedIndex); RefreshPurchaseLines(); PurchaseStatus.Text = $"{purchaseLines.Count} invoice line(s) ready.";
    }
    private void PurchaseProduct_Changed(object sender, System.Windows.Controls.SelectionChangedEventArgs e)
    {
        if (PurchaseLineProduct.SelectedItem is LocalProduct product) { PurchaseTaxRate.Text = product.TaxRateDisplay; PurchasePriceIncludesTax.IsChecked = product.PriceIncludesTax; PurchaseInputTaxCreditEligible.IsChecked = false; }
    }
    private void RefreshPurchaseLines() => PurchaseLinesGrid.ItemsSource = purchaseLines.Select(x => { var gst = GstCalculator.Calculate(x.Quantity, x.UnitCost, x.TaxRate, x.PriceIncludesTax, false); return new { x.Product, x.Quantity, UnitCost = x.UnitCost.ToString("0.00"), Rate = GstCalculator.FormatRate(x.TaxRate) + "%", Taxable = (gst.TaxablePaise / 100m).ToString("0.00"), Tax = (gst.TaxPaise / 100m).ToString("0.00"), Total = (gst.TotalPaise / 100m).ToString("0.00") }; }).ToArray();

    private void RefreshSupplierAccounts_Click(object sender, RoutedEventArgs e)
    {
        var balances = new SupplierAccounts(catalog).Balances().ToArray(); SupplierBalancesGrid.ItemsSource = balances;
        SupplierBalancesEmpty.Visibility = balances.Length == 0 ? Visibility.Visible : Visibility.Collapsed;
        SupplierPaymentContact.ItemsSource = new Contacts(catalog).List(ContactKind.Supplier);
    }
    private void RefreshAccounting()
    {
        if (!ready || TrialBalanceGrid is null) return;
        var accounting = new AccountingService(catalog); var balances = accounting.TrialBalance(); TrialBalanceGrid.ItemsSource = balances; AccountingJournalGrid.ItemsSource = accounting.RecentJournal();
        var debits = balances.Sum(x => x.DebitBalancePaise); var credits = balances.Sum(x => x.CreditBalancePaise);
        var today = DateOnly.FromDateTime(DateTime.Today); var fyStart = new DateOnly(today.Month >= 4 ? today.Year : today.Year - 1, 4, 1);
        var pnl = accounting.ProfitAndLossFor(fyStart, today); var sheet = accounting.BalanceSheetAsOf();
        AccountingStatus.Text = debits == credits
            ? $"Posted trial balance: Dr ₹{debits / 100m:N2} = Cr ₹{credits / 100m:N2} · FY sales ₹{pnl.SalesPaise / 100m:N2} · cost ₹{pnl.CostOfGoodsSoldPaise / 100m:N2} · expenses ₹{pnl.OperatingExpensesPaise / 100m:N2} · net ₹{pnl.NetProfitPaise / 100m:N2} · assets ₹{sheet.AssetsPaise / 100m:N2} · liabilities + equity ₹{(sheet.LiabilitiesPaise + sheet.EquityPaise) / 100m:N2} {(sheet.IsBalanced ? "(balanced)" : "(needs review)")}"
            : $"Ledger out of balance: debits ₹{debits / 100m:N2}, credits ₹{credits / 100m:N2}. Stop and contact support.";
    }
    private void RecordExpense_Click(object sender, RoutedEventArgs e)
    {
        if (!decimal.TryParse(ExpenseAmount.Text, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var amount)) { AccountingStatus.Text = "Enter an expense amount with up to two decimals."; ExpenseAmount.Focus(); return; }
        try { new AccountingService(catalog).RecordExpense(Guid.NewGuid(), ExpenseDescription.Text, amount, Method(ExpenseMethod)); ExpenseDescription.Clear(); ExpenseAmount.Clear(); RefreshAccounting(); AccountingStatus.Text = "Expense saved and journal entry balanced."; ExpenseDescription.Focus(); }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or SqliteException or IOException or OverflowException) { AccountingStatus.Text = $"Could not save expense: {ex.Message}"; }
    }
    private void SupplierPaymentContact_Changed(object sender, System.Windows.Controls.SelectionChangedEventArgs e)
    {
        if (!ready) return; var supplier = SupplierPaymentContact.SelectedItem as Contact; SupplierPaymentInvoice.ItemsSource = new SupplierAccounts(catalog).DueInvoices(supplier?.Id);
    }
    private void SupplierPayment_Click(object sender, RoutedEventArgs e)
    {
        if (SupplierPaymentContact.SelectedItem is not Contact supplier || SupplierPaymentInvoice.SelectedItem is not PurchaseDue invoice || !decimal.TryParse(SupplierPaymentAmount.Text, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var amount)) { SupplierAccountStatus.Text = "Select supplier, invoice, and enter amount."; return; }
        try { new SupplierAccounts(catalog).RecordPayment(Guid.NewGuid(), supplier.Id, invoice.PurchaseId, amount, Method(SupplierPaymentMethod)); SupplierPaymentAmount.Clear(); RefreshSupplierAccounts_Click(sender, e); SupplierPaymentContact.SelectedItem = supplier; SupplierAccountStatus.Text = "Supplier payment recorded."; }
        catch (Exception ex) when (ex is ArgumentException or SqliteException or IOException or OverflowException) { SupplierAccountStatus.Text = $"Could not record payment: {ex.Message}"; }
    }
    private void Backup_Click(object sender, RoutedEventArgs e)
    {
        if (!ready) return;
        var dialog = new SaveFileDialog { Title = "Save test backup to a new file on a separate drive", Filter = "Pilot database (*.db)|*.db", FileName = $"pilot-preview-{DateTime.Now:yyyyMMdd-HHmmss}.db", OverwritePrompt = false };
        if (dialog.ShowDialog(this) != true) return;
        try { catalog.BackupTo(dialog.FileName); StatusText.Text = "Backup saved and integrity-checked. Keep this copy on a separate drive and verify restore periodically."; }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or SqliteException or ArgumentException) { StatusText.Text = $"Backup failed: {ex.Message}"; }
    }

    private string DataDirectory => Path.GetDirectoryName(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Pilot", "DevelopmentPreview", "catalog.db"))!;
    private void DailyBackup()
    {
        try
        {
            var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Pilot", "Backups"); Directory.CreateDirectory(dir);
            var file = Path.Combine(dir, $"pilot-local-{DateTime.Now:yyyyMMdd-HHmmss}.db"); catalog.BackupTo(file);
            foreach (var old in Directory.GetFiles(dir, "pilot-local-*.db").OrderByDescending(File.GetLastWriteTimeUtc).Skip(30)) File.Delete(old);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or SqliteException) { StatusText.Text = $"Daily backup failed — make a separate backup: {ex.Message}"; }
    }
    private void Restore_Click(object sender, RoutedEventArgs e)
    {
        var dialog = new OpenFileDialog { Title = "Choose a Pilot database backup", Filter = "Pilot database (*.db)|*.db" }; if (dialog.ShowDialog(this) != true) return;
        if (MessageBox.Show(this, "Restore replaces the current local data. Pilot will first save a safety copy. Continue?", "Restore backup", MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes) return;
        try { var safetyCopy = catalog.RestoreFrom(dialog.FileName); MessageBox.Show(this, $"Backup restored. A safety copy of the replaced data is saved at:\n{safetyCopy}\n\nClose and reopen Pilot to load restored data.", "Restore complete", MessageBoxButton.OK, MessageBoxImage.Information); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or SqliteException or InvalidOperationException) { StatusText.Text = $"Restore failed: {ex.Message}"; }
    }
    private void ImportCsv_Click(object sender, RoutedEventArgs e)
    {
        var dialog = new OpenFileDialog { Title = "Import items and optional opening stock", Filter = "CSV files (*.csv)|*.csv" }; if (dialog.ShowDialog(this) != true) return;
        try { var result = new ProductCsv(catalog).Import(dialog.FileName); RefreshStock(); StatusText.Text = $"Imported {result.Imported} item(s). Rows with issues: {result.Errors.Count}. {string.Join(" | ", result.Errors.Take(8))}"; }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or FormatException or SqliteException or InvalidOperationException) { StatusText.Text = $"Import failed: {ex.Message}"; }
    }

    private static string Method(System.Windows.Controls.ComboBox box) => box.SelectedIndex switch { 1 => "upi", 2 => "bank", _ => "cash" };
    private void Window_PreviewKeyDown(object sender, System.Windows.Input.KeyEventArgs e)
    {
        if (e.Key != System.Windows.Input.Key.Enter || System.Windows.Input.Keyboard.FocusedElement is not DependencyObject focused) return;
        var combo = focused as System.Windows.Controls.ComboBox ?? FindVisualParent<System.Windows.Controls.ComboBox>(focused);
        if (combo?.Name == "SaleProduct") SaleProduct_KeyDown(combo, e);
    }
    private void FormField_KeyDown(object sender, System.Windows.Input.KeyEventArgs e)
    {
        if (e.Key != System.Windows.Input.Key.Enter || sender is not FrameworkElement field) return;
        if (field is System.Windows.Controls.ComboBox combo && combo.IsDropDownOpen) return;
        if (field is System.Windows.Controls.DatePicker datePicker && datePicker.IsDropDownOpen) return;
        switch (field.Name)
        {
            case "PriceInput": Add_Click(this, new RoutedEventArgs()); break;
            case "ContactPhone": SaveContact_Click(this, new RoutedEventArgs()); break;
            case "OpeningQuantity": Opening_Click(this, new RoutedEventArgs()); break;
            case "PurchaseCost": AddPurchaseLine_Click(this, new RoutedEventArgs()); break;
            case "SupplierPaymentAmount": SupplierPayment_Click(this, new RoutedEventArgs()); break;
            case "RepaymentAmount": Repayment_Click(this, new RoutedEventArgs()); break;
            case "SalePaid": SaleMethod.Focus(); break;
            case "SaleMethod": SaveSale_Click(this, new RoutedEventArgs()); break;
            case "ShopGstinInput": SaveShopSettings_Click(this, new RoutedEventArgs()); break;
            case "ReportSearch": RunReports_Click(this, new RoutedEventArgs()); break;
            default: field.MoveFocus(new System.Windows.Input.TraversalRequest(System.Windows.Input.FocusNavigationDirection.Next)); break;
        }
        e.Handled = true;
    }
    private static T? FindVisualParent<T>(DependencyObject child) where T : DependencyObject
    {
        for (var parent = System.Windows.Media.VisualTreeHelper.GetParent(child); parent is not null; parent = System.Windows.Media.VisualTreeHelper.GetParent(parent))
            if (parent is T match) return match;
        return null;
    }
    private void LoadShopSettings()
    {
        var settings = shopSettings.Get(); ShopNameInput.Text = settings.ShopName; ShopAddressInput.Text = settings.Address;
        ShopPhoneInput.Text = settings.Phone; ShopGstinInput.Text = settings.Gstin; ShopShowPaymentsInput.IsChecked = settings.ShowBillPaymentDetails;
    }
    private void SaveShopSettings_Click(object sender, RoutedEventArgs e)
    {
        try
        {
            shopSettings.Save(ShopNameInput.Text, ShopAddressInput.Text, ShopPhoneInput.Text, ShopGstinInput.Text, ShopShowPaymentsInput.IsChecked == true);
            RefreshPlaceOfSupply(); UpdateBillSummary(); ShopSettingsStatus.Text = "Shop details saved. They will appear on new bills."; SalesStatus.Text = "Shop details saved."; ShopNameInput.Focus();
        }
        catch (Exception ex) when (ex is ArgumentException or SqliteException or IOException or UnauthorizedAccessException)
        { ShopSettingsStatus.Text = ex.Message; ShopNameInput.Focus(); ShopNameInput.SelectAll(); }
    }
    private void RefreshPlaceOfSupply(string? preferredCode = null)
    {
        if (SalePlaceOfSupply is null) return;
        var buyerCode = GstRegistration.StateCodeFromGstin((SaleCustomer.SelectedItem as Contact)?.Gstin);
        var sellerCode = GstRegistration.StateCodeFromGstin(shopSettings.Get().Gstin);
        var code = preferredCode ?? buyerCode ?? sellerCode;
        SalePlaceOfSupply.SelectedItem = GstRegistration.States.FirstOrDefault(x => x.Code == code);
    }
    private void SaleCustomer_Changed(object sender, System.Windows.Controls.SelectionChangedEventArgs e)
    {
        if (!ready) return;
        var buyerCode = GstRegistration.StateCodeFromGstin((SaleCustomer.SelectedItem as Contact)?.Gstin);
        if (buyerCode is not null) RefreshPlaceOfSupply(buyerCode);
        UpdateBillSummary();
    }
    private void SalePlaceOfSupply_Changed(object sender, System.Windows.Controls.SelectionChangedEventArgs e) { if (ready) UpdateBillSummary(); }
    private void RefreshBillingPickers()
    {
        if (!ready) return;
        var productId = (SaleProduct.SelectedItem as LocalProduct)?.Id; var searchText = SaleProduct.Text;
        var all = catalog.List().ToArray();
        updatingSaleFilters = true;
        var brand = SaleCompanyFilter.SelectedItem?.ToString(); var type = SaleCategoryFilter.SelectedItem?.ToString();
        SaleCompanyFilter.ItemsSource = new[] { "All brands" }.Concat(all.Select(x => x.Brand).Where(x => !string.IsNullOrWhiteSpace(x)).Distinct(StringComparer.CurrentCultureIgnoreCase).Order(StringComparer.CurrentCultureIgnoreCase)).ToArray();
        SaleCategoryFilter.ItemsSource = new[] { "All types" }.Concat(all.Select(x => x.Category).Where(x => !string.IsNullOrWhiteSpace(x)).Distinct(StringComparer.CurrentCultureIgnoreCase).Order(StringComparer.CurrentCultureIgnoreCase)).ToArray();
        SaleCompanyFilter.SelectedItem = brand is not null && SaleCompanyFilter.Items.Contains(brand) ? brand : "All brands";
        SaleCategoryFilter.SelectedItem = type is not null && SaleCategoryFilter.Items.Contains(type) ? type : "All types";
        updatingSaleFilters = false;
        var selectedBrand = SaleCompanyFilter.SelectedItem?.ToString(); var selectedType = SaleCategoryFilter.SelectedItem?.ToString(); var query = searchText.Trim();
        var products = all.Where(x => (selectedBrand is null or "All brands" || string.Equals(x.Brand, selectedBrand, StringComparison.CurrentCultureIgnoreCase)) && (selectedType is null or "All types" || string.Equals(x.Category, selectedType, StringComparison.CurrentCultureIgnoreCase)) && (query.Length == 0 || new[] { x.Name, x.Sku, x.Brand, x.Category, x.ProductCategory, x.Subcategory, x.Model, x.Size, x.Description, x.Barcode }.Any(v => v.Contains(query, StringComparison.CurrentCultureIgnoreCase)))).ToArray();
        updatingSalePicker = true; SaleProduct.ItemsSource = products; SaleCustomer.ItemsSource = new Contacts(catalog).List(ContactKind.Customer);
        if (productId is not null) SaleProduct.SelectedItem = products.FirstOrDefault(x => x.Id == productId.Value);
        if (string.IsNullOrEmpty(searchText)) SaleProduct.SelectedIndex = -1;
        SaleProduct.Text = searchText; updatingSalePicker = false;
    }
    private void SaleFilter_Changed(object sender, System.Windows.Controls.SelectionChangedEventArgs e) { if (ready && !updatingSaleFilters) RefreshBillingPickers(); }
    private void SaleItemSearch_Changed(object sender, System.Windows.Controls.TextChangedEventArgs e)
    {
        if (!ready) return;
        if (updatingSalePicker) return;
        // Selecting a ComboBox row copies its display label into the editable text box.
        // Treat that as a committed selection, not a fresh search query that filters itself out.
        if (SaleProduct.SelectedItem is LocalProduct selected && string.Equals(SaleProduct.Text, selected.PickerLabel, StringComparison.CurrentCultureIgnoreCase))
        {
            SaleProduct.IsDropDownOpen = false;
            return;
        }
        RefreshBillingPickers();
        SaleProduct.IsDropDownOpen = SaleProduct.Items.Count > 0;
    }
    private void SaleProduct_GotKeyboardFocus(object sender, System.Windows.Input.KeyboardFocusChangedEventArgs e)
    {
        if (ready && SaleProduct.Items.Count > 0) SaleProduct.IsDropDownOpen = true;
    }
    private void SaleProduct_PreviewMouseLeftButtonDown(object sender, System.Windows.Input.MouseButtonEventArgs e)
    {
        if (e.OriginalSource is DependencyObject source && FindVisualParent<System.Windows.Controls.Primitives.ToggleButton>(source) is not null) return;
        if (ready && SaleProduct.Items.Count > 0) SaleProduct.IsDropDownOpen = true;
    }
    private void SaleProduct_KeyDown(object sender, System.Windows.Input.KeyEventArgs e)
    {
        if (e.Key == System.Windows.Input.Key.Enter)
        {
            if (SaleProduct.SelectedItem is not LocalProduct && SaleProduct.Items.Count > 0) SaleProduct.SelectedIndex = 0;
            if (SaleProduct.SelectedItem is LocalProduct) { SaleProduct.IsDropDownOpen = false; SaleQuantity.Focus(); SaleQuantity.SelectAll(); SaleLineFeedback.Text = ""; }
            else { SaleLineFeedback.Text = "No matching item. Try a code, company, category, or barcode."; SaleProduct.Focus(); }
            e.Handled = true;
        }
        else if (e.Key == System.Windows.Input.Key.Down && SaleProduct.Items.Count > 0) SaleProduct.IsDropDownOpen = true;
    }
    private void SaleQuantity_KeyDown(object sender, System.Windows.Input.KeyEventArgs e) { if (e.Key == System.Windows.Input.Key.Enter) { SaleUnitPrice.Focus(); SaleUnitPrice.SelectAll(); e.Handled = true; } }
    private void SaleUnitPrice_KeyDown(object sender, System.Windows.Input.KeyEventArgs e) { if (e.Key == System.Windows.Input.Key.Enter) { AddSaleLine_Click(sender, new RoutedEventArgs()); e.Handled = true; } }
    private void SalePaid_Changed(object sender, System.Windows.Controls.TextChangedEventArgs e) => UpdateBillSummary();
    private int EffectiveRate(LocalProduct product) => GstRegistration.StateCodeFromGstin(shopSettings.Get().Gstin) is null ? 0 : product.TaxRateBasisPoints;
    private bool IsInterstate()
    {
        var seller = GstRegistration.StateCodeFromGstin(shopSettings.Get().Gstin);
        var supply = (SalePlaceOfSupply.SelectedItem as IndianState)?.Code;
        return seller is not null && supply is not null && seller != supply;
    }
    private void UpdateBillSummary()
    {
        // WPF can raise SalePaid_Changed while InitializeComponent is still
        // constructing the controls, before the catalog and shop settings exist.
        if (!ready || CurrentBillTotal is null) return;
        try
        {
            var interstate = IsInterstate();
            var rows = draftLines.Select(x => GstCalculator.Calculate(x.Quantity, x.UnitPrice, EffectiveRate(x.Product), x.Product.PriceIncludesTax, interstate)).ToArray();
            var total = rows.Sum(x => x.TotalPaise); var tax = rows.Sum(x => x.TaxPaise); var cgst = rows.Sum(x => x.CgstPaise); var sgst = rows.Sum(x => x.SgstPaise); var igst = rows.Sum(x => x.IgstPaise);
            CurrentBillTotal.Text = $"₹{total / 100m:0.00}";
            CurrentTaxSummary.Text = tax == 0 ? (GstRegistration.StateCodeFromGstin(shopSettings.Get().Gstin) is null ? "GST disabled · add seller GSTIN in Settings" : "GST ₹0.00") : interstate ? $"Taxable ₹{rows.Sum(x => x.TaxablePaise) / 100m:0.00} · IGST ₹{igst / 100m:0.00}" : $"Taxable ₹{rows.Sum(x => x.TaxablePaise) / 100m:0.00} · CGST ₹{cgst / 100m:0.00} · SGST ₹{sgst / 100m:0.00}";
            if (SaleLinesGrid is not null && draftLines.Count > 0) SaleLinesGrid.ItemsSource = draftLines.Select(x => new { x.Product.Name, x.Quantity, UnitPrice = x.UnitPrice.ToString("0.00"), Total = GstCalculator.Calculate(x.Quantity, x.UnitPrice, EffectiveRate(x.Product), x.Product.PriceIncludesTax, interstate).TotalPaise / 100m }).ToArray();
        }
        catch (OverflowException) { CurrentBillTotal.Text = "Amount too large"; CurrentTaxSummary.Text = "Check bill quantities and prices."; }
    }
    private void Navigate_Click(object sender, RoutedEventArgs e)
    {
        if (sender is not System.Windows.Controls.Button button || button.Tag is not string pageName) return;
        Pages.SelectedItem = pageName switch { "ItemsTab" => ItemsTab, "StockTab" => StockTab, "PeopleTab" => PeopleTab, "SupplierTab" => SupplierTab, "AccountingTab" => AccountingTab, "ReportsTab" => ReportsTab, "SettingsTab" => SettingsTab, _ => BillsTab };
        foreach (var nav in new[] { NavBills, NavItems, NavStock, NavPeople, NavSupplier, NavAccounting, NavReports, NavSettings }) nav.Background = ReferenceEquals(nav, button) ? System.Windows.Media.Brushes.DarkSlateGray : System.Windows.Media.Brushes.Transparent;
        if (ReferenceEquals(button, NavSupplier)) RefreshSupplierAccounts_Click(sender, e);
        if (ReferenceEquals(button, NavAccounting)) RefreshAccounting();
        if (ReferenceEquals(button, NavStock)) RefreshStock();
        if (ReferenceEquals(button, NavPeople)) RefreshContacts();
        if (ReferenceEquals(button, NavBills)) { RefreshBillingPickers(); RefreshSales(); }
        if (ReferenceEquals(button, NavReports)) { RefreshReportFilters(); RunReports_Click(sender, e); }
        if (ReferenceEquals(button, NavSettings)) LoadShopSettings();
    }
    private void RefreshReportFilters()
    {
        if (!ready || ReportCustomer is null) return;
        var customerId = (ReportCustomer.SelectedItem as Contact)?.Id;
        var supplierId = (ReportSupplier.SelectedItem as Contact)?.Id;
        var productId = (ReportProduct.SelectedItem as LocalProduct)?.Id;
        var productText = ReportProduct.Text;
        var contacts = new Contacts(catalog);
        var customers = contacts.List(ContactKind.Customer).ToArray();
        var suppliers = contacts.List(ContactKind.Supplier).ToArray();
        var products = catalog.List().ToArray();
        ReportCustomer.ItemsSource = customers; ReportSupplier.ItemsSource = suppliers; ReportProduct.ItemsSource = products;
        ReportCustomer.SelectedItem = customers.FirstOrDefault(x => x.Id == customerId);
        ReportSupplier.SelectedItem = suppliers.FirstOrDefault(x => x.Id == supplierId);
        ReportProduct.SelectedItem = products.FirstOrDefault(x => x.Id == productId);
        if (productId is null) ReportProduct.Text = productText;
    }
    private ReportKind SelectedReportKind => ReportKindInput.SelectedIndex switch { 1 => ReportKind.Purchases, 2 => ReportKind.StockMovements, _ => ReportKind.Sales };
    private void ReportKind_Changed(object sender, System.Windows.Controls.SelectionChangedEventArgs e)
    {
        if (ReportKindInput is null || ReportCountLabel is null || ReportTotalLabel is null || ReportPaidLabel is null || ReportDueLabel is null) return;
        var kind = SelectedReportKind;
        ReportCountLabel.Text = kind switch { ReportKind.Purchases => "Invoices", ReportKind.StockMovements => "Movements", _ => "Bills" };
        ReportTotalLabel.Text = kind switch { ReportKind.Purchases => "Purchase total ₹", ReportKind.StockMovements => "Stock-in rows", _ => "Sales total ₹" };
        ReportPaidLabel.Text = kind switch { ReportKind.Purchases => "Paid to suppliers ₹", ReportKind.StockMovements => "Stock-out rows", _ => "Received ₹" };
        ReportDueLabel.Text = kind switch { ReportKind.Purchases => "Supplier due ₹", ReportKind.StockMovements => "Items affected", _ => "Customer due ₹" };
        if (ReportCustomer is not null) ReportCustomer.IsEnabled = kind is ReportKind.Sales or ReportKind.StockMovements;
        if (ReportSupplier is not null) ReportSupplier.IsEnabled = kind is ReportKind.Purchases or ReportKind.StockMovements;
        if (kind == ReportKind.Purchases && ReportCustomer is not null) ReportCustomer.SelectedIndex = -1;
        if (kind == ReportKind.Sales && ReportSupplier is not null) ReportSupplier.SelectedIndex = -1;
    }
    private void RunReports_Click(object sender, RoutedEventArgs e)
    {
        if (!ready) return;
        try
        {
            var from = ReportFrom.SelectedDate is DateTime fromDate ? DateOnly.FromDateTime(fromDate) : (DateOnly?)null;
            var through = ReportThrough.SelectedDate is DateTime throughDate ? DateOnly.FromDateTime(throughDate) : (DateOnly?)null;
            var item = ReportProduct.SelectedItem as LocalProduct;
            var search = ReportSearch.Text.Trim();
            if (item is null && !string.IsNullOrWhiteSpace(ReportProduct.Text)) search = string.Join(' ', new[] { search, ReportProduct.Text.Trim() }.Where(x => x.Length > 0));
            var result = new ReportsService(catalog).Run(SelectedReportKind, from, through,
                (ReportCustomer.SelectedItem as Contact)?.Id, (ReportSupplier.SelectedItem as Contact)?.Id, item?.Id, search);
            ReportsGrid.ItemsSource = result.Rows;
            ReportsEmpty.Visibility = result.Rows.Count == 0 ? Visibility.Visible : Visibility.Collapsed;
            ReportsEmpty.Text = result.Rows.Count == 0 ? "No records match these filters." : "";
            var summary = result.Summary;
            ReportCountValue.Text = summary.RecordCount.ToString("N0", CultureInfo.GetCultureInfo("en-IN"));
            if (SelectedReportKind == ReportKind.StockMovements)
            {
                ReportTotalValue.Text = summary.StockIncreaseCount.ToString("N0", CultureInfo.GetCultureInfo("en-IN"));
                ReportPaidValue.Text = summary.StockDecreaseCount.ToString("N0", CultureInfo.GetCultureInfo("en-IN"));
                ReportDueValue.Text = result.Rows.Select(x => x.Item).Distinct(StringComparer.CurrentCultureIgnoreCase).Count().ToString("N0", CultureInfo.GetCultureInfo("en-IN"));
            }
            else
            {
                ReportTotalValue.Text = $"₹{summary.TotalPaise / 100m:N2}";
                ReportPaidValue.Text = $"₹{summary.PaidPaise / 100m:N2}";
                ReportDueValue.Text = $"₹{summary.DuePaise / 100m:N2}";
            }
            ReportsStatus.Text = $"Showing {summary.RecordCount:N0} {SelectedReportKind switch { ReportKind.Purchases => "purchase invoice(s)", ReportKind.StockMovements => "stock movement(s)", _ => "bill(s)" }}. Dates use this computer's local time.";
        }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or SqliteException or IOException or OverflowException)
        { ReportsStatus.Text = $"Could not load report: {ex.Message}"; }
    }
    private void ClearReports_Click(object sender, RoutedEventArgs e)
    {
        ReportKindInput.SelectedIndex = 0; ReportFrom.SelectedDate = null; ReportThrough.SelectedDate = null;
        ReportCustomer.SelectedIndex = -1; ReportSupplier.SelectedIndex = -1; ReportProduct.SelectedIndex = -1; ReportProduct.Text = ""; ReportSearch.Clear();
        RunReports_Click(sender, e);
    }
    private void RefreshSales()
    {
        if (!ready) return;
        var sales = new SalesService(catalog).List(SalesSearch.Text).ToArray(); SalesGrid.ItemsSource = sales;
        SalesEmpty.Visibility = sales.Length == 0 ? Visibility.Visible : Visibility.Collapsed;
        SalesEmpty.Text = string.IsNullOrWhiteSpace(SalesSearch.Text) ? "No bills found. New sales will appear here." : "No bills match this search.";
        UpdateReceiptActions();
    }
    private void RefreshSales_Click(object sender, RoutedEventArgs e) { RefreshStock(); RefreshBillingPickers(); RefreshSales(); }
    private void SalesSearch_Changed(object sender, System.Windows.Controls.TextChangedEventArgs e) { if (ready) RefreshSales(); }
    private void SalesSelection_Changed(object sender, System.Windows.Controls.SelectionChangedEventArgs e)
    {
        if (SalesGrid?.SelectedItem is SaleRecord row) SelectedDue.Text = $"Bill {row.BillNumber}: due ₹{row.DuePaise / 100m:0.00}";
        else if (SelectedDue is not null) SelectedDue.Text = "Select a bill to see its balance.";
        UpdateReceiptActions();
    }
    private void UpdateReceiptActions()
    {
        if (DownloadSelectedReceiptButton is null) return;
        var available = SalesGrid?.SelectedItem is SaleRecord || latestSavedSaleId is not null;
        DownloadSelectedReceiptButton.IsEnabled = available; PrintSelectedReceiptButton.IsEnabled = available;
    }
    private void SaleProduct_Changed(object sender, System.Windows.Controls.SelectionChangedEventArgs e)
    {
        if (SaleProduct.SelectedItem is LocalProduct product) { SaleUnitPrice.Text = product.PriceDisplay; SalePriceLabel.Text = product.PriceIncludesTax ? "Price incl. GST ₹" : "Price excl. GST ₹"; SelectedItemSummary.Text = product.PickerLabel; }
    }
    private void AddSaleLine_Click(object sender, RoutedEventArgs e)
    {
        SaleLineFeedback.Foreground = new System.Windows.Media.SolidColorBrush(System.Windows.Media.Color.FromRgb(154, 61, 46));
        if (SaleProduct.SelectedItem is not LocalProduct product) { SaleLineFeedback.Text = "Choose an item from the list first."; SaleProduct.Focus(); return; }
        if (!decimal.TryParse(SaleQuantity.Text, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var qty) || qty <= 0 || qty > 1_000_000_000m || qty != decimal.Round(qty, 3)) { SaleLineFeedback.Text = "Enter a quantity greater than zero with up to 3 decimal places."; SaleQuantity.Focus(); SaleQuantity.SelectAll(); return; }
        if (!decimal.TryParse(SaleUnitPrice.Text, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var price) || price < 0 || price > 9_999_999_999m || price != decimal.Round(price, 2)) { SaleLineFeedback.Text = "Enter a valid price with up to 2 decimal places."; SaleUnitPrice.Focus(); SaleUnitPrice.SelectAll(); return; }
        if (qty > product.AvailableQuantity) { SaleLineFeedback.Text = product.AvailableQuantity <= 0 ? $"{product.Name} is out of stock. Enter opening stock or record a purchase first." : $"Only {product.AvailableQuantity:0.###} {product.Unit} available."; SaleQuantity.Focus(); SaleQuantity.SelectAll(); return; }
        if (draftLines.Any(x => x.Product.Id == product.Id)) { SaleLineFeedback.Text = "This item is already on the bill."; SaleProduct.Focus(); return; }
        draftLines.Add((product, qty, price)); SaleLinesGrid.ItemsSource = draftLines.Select(x => new { x.Product.Name, x.Quantity, UnitPrice = x.UnitPrice.ToString("0.00"), Total = GstCalculator.Calculate(x.Quantity, x.UnitPrice, EffectiveRate(x.Product), x.Product.PriceIncludesTax, IsInterstate()).TotalPaise / 100m }).ToArray();
        SaleLinesEmpty.Visibility = Visibility.Collapsed; UpdateBillSummary(); SalesFooter.Text = "Enter the amount received; the remaining balance will be saved as customer credit.";
        SaleLineFeedback.Foreground = System.Windows.Media.Brushes.DarkGreen; SaleLineFeedback.Text = $"Added {product.Name} · {qty:0.###} {product.Unit}.";
        SaleProduct.SelectedIndex = -1; SaleProduct.Text = ""; SelectedItemSummary.Text = ""; SaleQuantity.Clear(); SaleUnitPrice.Clear(); SalePaid.Text = "0"; RefreshBillingPickers(); SaleProduct.Focus(); SalesStatus.Text = $"{product.Name} added to the bill.";
    }
    private void SaveSale_Click(object sender, RoutedEventArgs e)
    {
        if (!ready || draftLines.Count == 0) { SalesStatus.Text = "Add at least one item to the bill."; SalesFooter.Text = SalesStatus.Text; SaleProduct.Focus(); return; }
        if (!decimal.TryParse(SalePaid.Text, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var paid)) { SalesStatus.Text = "Enter the amount received now."; SalesFooter.Text = SalesStatus.Text; SalePaid.Focus(); SalePaid.SelectAll(); return; }
        try
        {
            var customer = SaleCustomer.SelectedItem as Contact; var typedCustomerName = SaleCustomer.Text.Trim();
            var id = new SalesService(catalog).Complete(Guid.NewGuid(), customer?.Id, customer?.Name ?? (typedCustomerName.Length == 0 ? null : typedCustomerName), draftLines.Select(x => new SaleLine(x.Product.Id, x.Quantity, x.UnitPrice)).ToArray(), paid, Method(SaleMethod), (SalePlaceOfSupply.SelectedItem as IndianState)?.Code ?? "", customer?.Gstin);
            var receipt = new SalesService(catalog).Receipt(id); latestSavedSaleId = id; SavedReceiptActions.Visibility = Visibility.Visible;
            draftLines.Clear(); SaleLinesGrid.ItemsSource = null; SaleLinesEmpty.Visibility = Visibility.Visible; SaleLinesEmpty.Text = "Start by scanning a barcode or searching for an item above."; SalePaid.Text = "0"; SaleCustomer.SelectedIndex = -1; SaleCustomer.Text = string.Empty; UpdateBillSummary(); SalesFooter.Text = $"Bill {receipt.BillNumber} saved · total ₹{receipt.TotalPaise / 100m:0.00} · due ₹{receipt.DuePaise / 100m:0.00}. Use Download receipt or Print receipt."; SalesStatus.Text = "Bill saved on this computer."; RefreshSales(); SalesGrid.SelectedItem = SalesGrid.Items.OfType<SaleRecord>().FirstOrDefault(x => x.Id == id); UpdateReceiptActions(); RefreshStock(); SaleProduct.Focus();
        }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or SqliteException or IOException or OverflowException) { SalesStatus.Text = $"Could not save bill: {ex.Message}"; SalesFooter.Text = SalesStatus.Text; }
    }
    private void Repayment_Click(object sender, RoutedEventArgs e)
    {
        if (SalesGrid.SelectedItem is not SaleRecord row) { SalesStatus.Text = "Select a bill first."; return; }
        if (!decimal.TryParse(RepaymentAmount.Text, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var amount)) { SalesStatus.Text = "Enter the amount received."; return; }
        try { new SalesService(catalog).RecordPayment(Guid.NewGuid(), row.Id, amount, Method(RepaymentMethod)); RepaymentAmount.Clear(); RefreshSales(); SalesStatus.Text = "Payment recorded."; }
        catch (Exception ex) when (ex is ArgumentException or SqliteException or IOException or OverflowException) { SalesStatus.Text = $"Could not record payment: {ex.Message}"; }
    }
    private void PrintReceipt_Click(object sender, RoutedEventArgs e)
    {
        var saleId = (SalesGrid.SelectedItem as SaleRecord)?.Id ?? latestSavedSaleId;
        if (saleId is null) { SalesStatus.Text = "Select a bill, or save one first."; return; }
        try
        {
            var receipt = new SalesService(catalog).Receipt(saleId.Value); var document = new FlowDocument { PagePadding = new Thickness(36), FontFamily = new System.Windows.Media.FontFamily("Segoe UI"), FontSize = 10 };
            var title = string.IsNullOrWhiteSpace(receipt.Shop.ShopName) ? "PILOT" : receipt.Shop.ShopName;
            document.Blocks.Add(new Paragraph(new Run(title)) { FontSize = 20, FontWeight = FontWeights.Bold, TextAlignment = TextAlignment.Center });
            var shopLines = new[] { receipt.Shop.Address, receipt.Shop.Phone.Length > 0 ? "Phone: " + receipt.Shop.Phone : "", receipt.Shop.Gstin.Length > 0 ? "GSTIN: " + receipt.Shop.Gstin : "" }.Where(x => !string.IsNullOrWhiteSpace(x));
            if (shopLines.Any()) document.Blocks.Add(new Paragraph(new Run(string.Join("\n", shopLines))) { TextAlignment = TextAlignment.Center });
            var stateName = GstRegistration.States.FirstOrDefault(x => x.Code == receipt.PlaceOfSupplyCode)?.Name ?? receipt.PlaceOfSupplyCode;
            document.Blocks.Add(new Paragraph(new Run($"Bill: {receipt.BillNumber}\nCustomer: {receipt.CustomerName}\n{(receipt.BuyerGstin.Length > 0 ? "Buyer GSTIN: " + receipt.BuyerGstin + "\n" : "")}Place of supply: {stateName}\nDate: {FormatReceiptDate(receipt.Date)}")));
            var table = new Table(); foreach (var _ in Enumerable.Range(0, 7)) table.Columns.Add(new TableColumn()); var group = new TableRowGroup(); var header = new TableRow(); foreach (var cell in new[] { "Item / HSN", "Qty", "Rate ₹", "GST %", "Taxable ₹", "GST ₹", "Total ₹" }) header.Cells.Add(new TableCell(new Paragraph(new Run(cell)))); group.Rows.Add(header);
            foreach (var line in receipt.Lines) { var tr = new TableRow(); foreach (var cell in new[] { line.Name + (line.HsnCode.Length > 0 ? "\nHSN " + line.HsnCode : ""), line.Quantity.ToString("0.###"), (line.UnitPricePaise / 100m).ToString("0.00"), GstCalculator.FormatRate(line.TaxRateBasisPoints) + "%", (line.TaxablePaise / 100m).ToString("0.00"), (line.TaxPaise / 100m).ToString("0.00"), (line.TotalPaise / 100m).ToString("0.00") }) tr.Cells.Add(new TableCell(new Paragraph(new Run(cell)))); group.Rows.Add(tr); }
            table.RowGroups.Add(group); document.Blocks.Add(table);
            var taxBreakdown = receipt.IgstPaise > 0 ? $"IGST: ₹{receipt.IgstPaise / 100m:0.00}" : $"CGST: ₹{receipt.CgstPaise / 100m:0.00}\nSGST: ₹{receipt.SgstPaise / 100m:0.00}";
            var totals = $"Taxable value: ₹{receipt.TaxablePaise / 100m:0.00}\n{taxBreakdown}\nTotal GST: ₹{receipt.TaxPaise / 100m:0.00}\nTotal: ₹{receipt.TotalPaise / 100m:0.00}";
            if (receipt.Shop.ShowBillPaymentDetails) totals += $"\nReceived: ₹{receipt.PaidPaise / 100m:0.00}\nBalance due: ₹{receipt.DuePaise / 100m:0.00}";
            document.Blocks.Add(new Paragraph(new Run(totals)) { FontWeight = FontWeights.Bold, TextAlignment = TextAlignment.Right });
            var dialog = new System.Windows.Controls.PrintDialog(); if (dialog.ShowDialog() == true) { dialog.PrintDocument(((IDocumentPaginatorSource)document).DocumentPaginator, $"Pilot bill {receipt.BillNumber}"); SalesStatus.Text = $"Print sent for bill {receipt.BillNumber}."; }
        }
        catch (Exception ex) when (ex is ArgumentException or SqliteException or IOException or InvalidOperationException) { SalesStatus.Text = $"Could not print receipt: {ex.Message}"; }
    }

    private void DownloadReceipt_Click(object sender, RoutedEventArgs e)
    {
        var saleId = (SalesGrid.SelectedItem as SaleRecord)?.Id ?? latestSavedSaleId;
        if (saleId is null) { SalesStatus.Text = "Select a bill, or save one first."; return; }
        try
        {
            var receipt = new SalesService(catalog).Receipt(saleId.Value);
            var dialog = new SaveFileDialog { Title = "Download bill receipt", Filter = "Printable HTML receipt (*.html)|*.html", DefaultExt = ".html", AddExtension = true, FileName = $"Pilot-bill-{SafeFileName(receipt.BillNumber)}.html", OverwritePrompt = true };
            if (dialog.ShowDialog(this) != true) return;
            static string E(string value) => System.Net.WebUtility.HtmlEncode(value);
            var rows = string.Join("", receipt.Lines.Select(line => $"<tr><td>{E(line.Name)}{(line.HsnCode.Length > 0 ? "<br><small>HSN " + E(line.HsnCode) + "</small>" : "")}</td><td>{line.Quantity:0.###}</td><td>₹{line.UnitPricePaise / 100m:0.00}</td><td>{GstCalculator.FormatRate(line.TaxRateBasisPoints)}%</td><td>₹{line.TaxablePaise / 100m:0.00}</td><td>₹{line.TaxPaise / 100m:0.00}</td><td>₹{line.TotalPaise / 100m:0.00}</td></tr>"));
            var shop = receipt.Shop;
            var paymentRows = shop.ShowBillPaymentDetails ? $"<div class=\"total\">Received: ₹{receipt.PaidPaise / 100m:0.00}<br>Balance due: ₹{receipt.DuePaise / 100m:0.00}</div>" : "";
            var placeName = GstRegistration.States.FirstOrDefault(x => x.Code == receipt.PlaceOfSupplyCode)?.Name ?? receipt.PlaceOfSupplyCode;
            var taxBreakdownHtml = receipt.IgstPaise > 0 ? $"IGST: ₹{receipt.IgstPaise / 100m:0.00}" : $"CGST: ₹{receipt.CgstPaise / 100m:0.00}<br>SGST: ₹{receipt.SgstPaise / 100m:0.00}";
            var invoiceTitle = shop.Gstin.Length > 0 ? "Tax Invoice" : "Bill";
            var html = $"<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>{invoiceTitle} {E(receipt.BillNumber)}</title><style>body{{font:14px Arial,sans-serif;color:#193239;max-width:980px;margin:32px auto;padding:24px}}header{{text-align:center;border-bottom:1px solid #ccd8d6;padding-bottom:16px}}h1{{font-size:24px;margin:0 0 8px}}.meta{{display:flex;justify-content:space-between;margin:18px 0}}table{{width:100%;border-collapse:collapse}}th,td{{padding:9px 6px;border-bottom:1px solid #dce5e3;text-align:right}}th:first-child,td:first-child{{text-align:left}}.total{{text-align:right;font-weight:700;line-height:1.8;margin-top:16px}}@media print{{body{{margin:0 auto;padding:8mm}}}}</style></head><body><header><h1>{E(string.IsNullOrWhiteSpace(shop.ShopName) ? "PILOT" : shop.ShopName)}</h1><div>{E(shop.Address)}</div><div>{(shop.Phone.Length > 0 ? "Phone: " + E(shop.Phone) : "")}</div><div>{(shop.Gstin.Length > 0 ? "GSTIN: " + E(shop.Gstin) : "")}</div></header><h2>{invoiceTitle}</h2><section class=\"meta\"><div><b>Bill:</b> {E(receipt.BillNumber)}<br><b>Customer:</b> {E(receipt.CustomerName)}<br>{(receipt.BuyerGstin.Length > 0 ? "<b>Buyer GSTIN:</b> " + E(receipt.BuyerGstin) + "<br>" : "")}<b>Place of supply:</b> {E(placeName)}</div><div><b>Date:</b> {E(FormatReceiptDate(receipt.Date))}</div></section><table><thead><tr><th>Item / HSN</th><th>Qty</th><th>Rate</th><th>GST %</th><th>Taxable</th><th>GST</th><th>Amount</th></tr></thead><tbody>{rows}</tbody></table><div class=\"total\">Taxable value: ₹{receipt.TaxablePaise / 100m:0.00}<br>{taxBreakdownHtml}<br>Total GST: ₹{receipt.TaxPaise / 100m:0.00}<br>Total: ₹{receipt.TotalPaise / 100m:0.00}</div>{paymentRows}</body></html>";
            File.WriteAllText(dialog.FileName, html, new System.Text.UTF8Encoding(encoderShouldEmitUTF8Identifier: false));
            SalesStatus.Text = $"Receipt downloaded: {dialog.FileName}"; SalesFooter.Text = $"Bill {receipt.BillNumber} saved · receipt downloaded. You can print it from your browser.";
        }
        catch (Exception ex) when (ex is ArgumentException or SqliteException or IOException or UnauthorizedAccessException or InvalidOperationException) { SalesStatus.Text = $"Could not download receipt: {ex.Message}"; }
    }

    private static string FormatReceiptDate(string value)
    {
        return DateTimeOffset.TryParse(value, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var date)
            ? date.ToLocalTime().ToString("dd-MMM-yyyy HH:mm", CultureInfo.GetCultureInfo("en-IN"))
            : value;
    }

    private static string SafeFileName(string value)
    {
        foreach (var invalid in Path.GetInvalidFileNameChars()) value = value.Replace(invalid, '-');
        return value;
    }
}
