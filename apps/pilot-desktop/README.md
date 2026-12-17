# Pilot desktop

Pilot desktop is the Windows, offline-first edition intended for one shop computer. This folder is separate from the cloud application. It is currently a **development preview**, not a complete accounting product and not ready for production or live GST billing.

## Current preview capabilities

- Local item and contact management, CSV catalog import, opening stock and multi-line purchases.
- Multi-line sales, customer credit balances and repayments, supplier purchase balances and payments.
- Operational sales, purchase and stock-movement reports.
- Initial double-entry postings for sales, purchases, customer receipts, supplier payments and manually entered operating expenses, with a trial-balance activity view.
- Sales and purchase GST snapshots with per-line rates and inclusive/exclusive prices, place of supply and CGST/SGST versus IGST calculations. Purchase input-tax credit is opt-in per line.
- Initial inventory valuation using weighted-average cost, opening stock cost, sale cost snapshots and COGS postings. Accounts includes preliminary P&L and balance-sheet views.
- Local integrity-checked backup at app launch and every four hours while the app stays open, plus manual restore with a pre-restore safety copy. Automatic copies stay on the same computer and are not a disk-loss backup.

## Not yet implemented

- Complete accounting: opening cash/bank/receivable/payable/equity balances, reconciliation, period close, financial statement validation, and accountant-approved inventory/profit reconciliation. The Accounts views are preliminary.
- GST returns/reconciliation, validated tax invoice compliance, sales/purchase returns and credit/debit notes.
- Dedicated restaurant table/KOT/recipe workflows, grocery weighing/batches/expiry, apparel variants, or jurisdiction-specific regulated-shop workflows.
- Production-grade roles/audit, verified off-device backup automation, signed installer, safe automatic updates, subscription controls, and accepted real-device/shop scenarios.

See [PLAN.md](PLAN.md) for universal product scope, vertical modules and release order; [ARCHITECTURE.md](ARCHITECTURE.md) for local/cloud boundaries; and [SCHEMA.md](SCHEMA.md) for the development database.

## Build and run the preview

On Windows with the .NET 10 SDK and Windows Desktop targeting pack, from the repository root:

```powershell
dotnet build apps/pilot-desktop/Pilot.Desktop/Pilot.Desktop.csproj -c Debug
dotnet run --project apps/pilot-desktop/Pilot.Desktop/Pilot.Desktop.csproj -c Debug --no-build
```

The app stores preview data at `%LOCALAPPDATA%\Pilot\DevelopmentPreview\catalog.db`. Do not store real shop records in this preview. Backups are local and unencrypted; they do not protect against computer or disk loss.

## Item import

Template: [item-import-template.csv](item-import-template.csv). Required columns are `name`, `sku`, `selling_price`, and `buying_price`. Optional fields include category, subcategory, type, specification, size, unit, description, barcode, HSN/SAC, opening stock, `gst_rate`, and `price_includes_tax` (`true`/`false`). Opening stock becomes a stock movement. Imports add rows and do not update existing SKUs.

For preview sales and purchases, seller/buyer GSTIN state and place of supply determine intrastate CGST/SGST versus interstate IGST. Purchase input tax credit must be explicitly selected for each line. Item tax rates and invoice behavior must be reviewed by the shop's accountant. The calculation feature is not a certification of GST compliance or return filing.

## Production status

The WPF preview may be built and run locally, but no production installer or signed release has been published. Complete the product and release gates in [PLAN.md](PLAN.md) before using it for everyday business or GST invoices. A future universal product must validate each shop vertical against its real hardware, sales, stock, accounting and tax workflows; one generic screen does not establish support for every shop type.
