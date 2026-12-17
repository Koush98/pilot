# Pilot universal shop system: product plan

## Product promise

Pilot's shared foundation should support everyday counter billing, inventory, customer/supplier balances, operational reports, and accountant-reviewed tax settings for many small-shop categories. A generic product catalog is not enough to claim every vertical is supported. Restaurant service/table/KOT, grocery weighing and batch/expiry, apparel variants, regulated liquor inventory, and multi-location stock need explicit workflows and acceptance checks.

The present Windows app remains a single-computer development preview. The roadmap below is the target; it is not a statement that the features already exist or that the current app is production-ready.

## Shared foundation for every shop

- Business profile, financial year, currency, invoice numbering, receipt and printer setup.
- Flexible item/service catalog: SKU/barcode, category/subcategory, brand, description/specification, unit, tax code/rate, inclusive/exclusive pricing, cost and selling price; support services and non-stock items where needed.
- Fast keyboard-first checkout: scan/search, visible stock, quantity, line discount, bill discount, price override permission, hold/resume sale, tender split, change due, receipt/reprint, credit sale and payment allocation.
- Inventory ledger: opening balances, purchase receipts, sales, adjustments, transfers, physical counts, returns, reorder alerts, valuation policy and a traceable movement history.
- Customer/supplier directory with GSTIN/address, opening balance, statement, receipts/payments, allocation, credit notes and aging.
- Common operations reports with period, item, category, party and payment filters; export and reconciled totals.
- Local backup/recovery, access roles, audit trail, safe data export, signed installation, update/rollback and documented support.

## Vertical modules

| Shop type | Additional workflows that need dedicated design |
|---|---|
| Hardware/electrical | Pack/unit conversions (coil, meter, piece), specifications/ratings, alternate barcode/SKU, contractor credit, purchase price changes, quote/order workflow if required |
| Grocery/general store | Weighed goods and scale integration, fractional units, batches/expiry, barcode labels, combo/loose sales and shrinkage |
| Restaurant/cafe | Dine-in/takeaway/delivery, tables, kitchen order tickets, modifiers/add-ons, split/merge bills, service charges and recipe/ingredient stock consumption |
| Apparel | Size/color variants, matrix entry, variant barcode, exchanges and season/markdown pricing |
| Liquor/regulated retail | Pack/size/excise fields, local license rules, age/regulated sale controls and jurisdiction-specific reports |

Do not present a vertical as supported until its real checkout, inventory, tax and return scenarios pass shop acceptance.

## Accounting and tax release scope

- Double-entry chart of accounts and journal engine; every posted transaction balances debits and credits and retains a source link.
- Opening trial balance, cash/bank accounts and reconciliation, expense/income vouchers, owner capital/drawings, fixed assets/depreciation policy, receivable/payable control accounts, and period close/reversal workflow.
- Financial reports: trial balance, general ledger, profit and loss, balance sheet, cash/bank book, receivable/payable aging, and inventory valuation. Define costing (FIFO/weighted average) with the accountant before publishing profit figures.
- Sales and purchase invoices snapshot tax codes, HSN/SAC, taxable base, discounts, rounding and CGST/SGST/IGST. Credit/debit notes and returns reverse stock, party balances and tax consistently.
- GST summaries/reconciliation and export formats only after an Indian tax professional verifies applicability, registrations, rates, place of supply, invoice fields, rounding, return mapping and current statutory requirements. Do not claim that Pilot files returns unless an authorized filing integration is separately implemented and certified.

## Current state and release gates

The preview has local item/contact management, opening stock, purchases, sales, customer repayments, supplier payments, basic operational reports, local backup/restore, sales and purchase tax snapshots, weighted-average inventory valuation and COGS postings, and preliminary P&L/balance-sheet views. It does **not** have complete accounting: opening balances, cash/bank reconciliation, period close and validated financial statements are missing. Returns, GST return reconciliation/filing, vertical acceptance, roles/audit, resilient off-device backups, signed installer/update, and accountant/shop validation are also missing. Its current data and UI are development-only.

### Implementation order

1. Agree target pilot workflow and hardware with the first shop; record sample bills, product import, tax decisions and expected reports.
2. Stabilize shared catalog, checkout and stock ledger; cover price override, discounts, tender, held bills, stock adjustments and returns with explicit transactions.
3. Complete reviewed opening balances, cash/bank reconciliation, expense categories and period close; reconcile all financial reports against accountant-approved records.
4. Add credit/debit notes, returns and accountant-validated GST summaries/reconciliation.
5. Build one vertical workflow at a time, starting with hardware/electrical for the first customer. Add restaurant/grocery modules only against real workflows and devices.
6. Add roles, audit, verified off-device backup/restore, signed installer, safe update/rollback, export and support runbooks.
7. Run automated migration/domain/integration tests plus realistic shop acceptance and recovery exercises. Do not load live customer data or claim production readiness until critical checks pass.

## Local/cloud architecture

The first target remains one Windows computer with a local SQLite database and no internet dependency for billing. Keep business rules behind provider-independent services so a later cloud edition can be designed separately. Do not enable automatic local/cloud synchronization until stable IDs, durable change logs, retry handling and conflict/reconciliation behavior are designed and tested. Multiple computers sharing a database file is not a supported substitute for a server.
