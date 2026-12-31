# Pilot POS Shop Pilot Guide

This short guide is for a supervised shop trial. Keep the shop's existing billing process available until the owner accepts the trial and the accountant approves invoice output.

## First setup

1. Register the owner account and record the shop's legal name, address, GST state code and GSTIN in **Settings → Business**.
2. Add the shop's stores and front counters. Assign staff only the roles they need.
3. Add products in **Items** or import a CSV using the page's sample template. Check names, units, selling prices, buying costs, tax category, brand and category before saving.
4. Enter opening quantities in **Opening stock**. Confirm the store and unit cost before posting.
5. Create one low-value test purchase from the correct supplier, then confirm the supplier balance and stock movement.

## Counter checks

1. Search by name, SKU and barcode. Add a few items, edit price/discount/quantity, and verify the total before saving.
2. Test cash, UPI, card and credit payments, including a part-paid invoice. Verify paid and due amounts in the report.
3. Print on the shop's actual thermal printer and scan its actual barcode labels. Confirm paper width, readable GSTIN and tax totals with the shop's accountant.
4. Open a saved bill from **Reports → Sales** and verify the customer, items, totals and payment allocation. Open a purchase invoice from **Reports → Purchases** and compare it with the supplier document.
5. Process a supervised partial return and confirm the refund, customer balance and stock restock choice.
6. Review sales, purchase, stock movement and GST preparation reports for the same date range.

## Internet interruption

Browser billing requires the API and database to be reachable. The edge SQLite tool is a separate preparation utility; it does not connect the browser POS to offline checkout. If the internet or API fails, stop submitting duplicate bills, note the last confirmed invoice number, and use the shop's existing billing process until service returns. Reconcile any recorded paper sales before resuming Pilot.

## Trial record

Record the date, shop/store, operator, browser/device, printer model, scanner model, test invoice numbers, report checks, failures and the owner's acceptance. Never run test sales in production books without the owner's approval.
