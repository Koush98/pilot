# Madhushala To Pilot: Evidence And Gap Register

## Boundary

The user clarified that Madhushala is domain reference, not a product to copy. New product acceptance follows `../PRODUCT_DIRECTION.md`: modern retail + liquor first, West Bengal policy scope, shared HRMS and later verticals. This map records reference evidence/gaps; reproducing every legacy screen is not a release requirement. Pilot retains its .NET/PostgreSQL modular monolith; the separate Madhushala Pro SQL Server architecture is not an instruction to replace Pilot's stack. Legacy source is read-only under `E:\Madhusala POS\Madhushala Ultimate`. Its prior discovery documents and traceability matrix are supporting evidence, not proof of executable parity.

On 2026-10-23 the user confirmed the database backup and exported legacy reports are not currently available. Therefore **no live legacy-output parity is claimed**. Source-derived tests reproduce visible expressions; stored procedure, configuration-dependent and Crystal formulas remain unverified. The inventory records individual forms/report names and SHA-256 provenance, including unmapped/unknown variants. Regenerate with `powershell -File scripts/inventory-madhushala.ps1`; it never executes or writes legacy code.

Statuses: Existing = working Pilot capability, not necessarily legacy-equivalent; Added = implemented in this first liquor tranche; Partial = workflow still differs/incomplete; Missing = not implemented; Blocked = cannot assert behavior from present evidence. None means independently validated legacy output.

## Screens And Transactions

| Legacy screen / family | Source behavior | Pilot destination | Status / gap |
|---|---|---|---|
| frm_login, frm_Multilogin | Company/year/user context | /login; tenant token; terminals | Partial: tenant identity exists; company/year switching and locked financial periods missing |
| frm_userinfo, frm_userrights | User CRUD, module/action grants | /administration | Existing, intentionally live role checks rather than global desktop rights |
| frm_companyinfo, frm_companyparameter*, frm_sys_admin | License, printer, purchase/tax/account policies | Seeded tenancy; limited admin | Missing operational settings/license master and legacy policy parity |
| frm_yearcreation | Selected year, carry openings | Stock-document year/date fields | Partial: date bounds retained per document; year master/carry-forward/closure missing |
| frm_storage, countermst | Shop/godown/counter | Locations, warehouses, terminals; /liquor selectors | Partial: tenant/location-owned reads; no warehouse creation UI or intercompany transfer |
| frm_masters, Frm_ManufacturerMaster, frm_itemmstadd* | Category, brand, manufacturer, KFL, ml, pack, barcodes | Catalog + /liquor Items | Added FL/CS profile, brand/manufacturer, bottle ml, pack, excise-code reference. Existing product is the sellable bottle SKU. Independent brand/manufacturer/KFL masters, secondary barcodes, NAI unit model missing |
| frm_SalesRate, frm_Create_rate_name | Named rate plans | Product price | Missing rate plans, effective rates, MRP bands/history |
| frm_Taxscm | Configurable tax schemes | Existing GST calculator | Blocked: not a liquor-tax parity implementation; no automatic liquor tax inference |
| frmExciseItemMaster, frmExciseTagMaster, frm_tagging | Excise item/report mappings | Profile excise code | Partial reference only; no government catalogue validation or statutory mapping |
| frm_countersales | FL/CS/NAI sale, rate, discount, stock, accounts, excise aggregation | /pos, completion service | Partial: generic invoice/payment/stock exists; added whole-bottle guards. Separate FL/CS series, selected-year sale dating, excise aggregation, legacy tax/accounting missing |
| frm_countersales_batch | Batch allocation, batch prices | None | Missing; no batch availability, FEFO or batch posting claimed |
| frm_SalesQRCode, frm_KotBilltPrinting | QR/KOT/print formats | Existing receipt printing | Partial; QR/KOT and Crystal layout parity missing |
| frm_purchase | Supplier invoice/TP, cases/loose/free, rates/tax/accounts | /liquor Stock Documents: PurchaseReceipt | Added quantity receipt and immutable snapshots; supplier/invoice/TP text references. NOT purchase invoice accounting, cost/tax, supplier balances or duplicate-supplier-invoice enforcement |
| frmImportfromPDF, FrmJson, frmDownloading | BEVCO/import staging | None | Missing; no automatic import/posting |
| frm_stocktransfer, frm_stocktransfer2 | Cases/loose between shops | /liquor Stock Documents: Transfer | Added atomic linked out/in stock entries, sufficient stock, same-organization boundary. No external/cross-company transfer or batch support |
| Opening stock | Initial stock | Existing inventory opening API/UI | Existing, added whole-bottle validation for profiled products; no bulk case-entry opening screen |
| frm_breakageentry | Shop, quantity, bill/TP, ledger, excise | /liquor Stock Documents: Breakage | Added stock loss document, reason, optional invoice/TP. Ledger and excise side effects missing; original purchases not relationally matched |
| Sale return/reference bill | Reference original and reversal | Existing corrections | Partial: immutable referenced correction intentionally replaces rewriting originals; whole-bottle return guard added. Exact legacy return branches unverified |
| Purchase return | Supplier return | None | Missing; do not substitute generic adjustment |
| frm_payment, frm_receipt_voucher, frm_contra_entry, frm_journal_vch, frm_reconciliation, frm_cheque | Double-entry vouchers/matching | None | Missing; cash drawer is not an accounting ledger |
| frm_dayclose | Day close | Cash drawer close | Missing business-day lock/reopen; drawer close is not equivalent |
| frm_fine | Excise fine | None | Blocked pending detailed source discovery |
| frm_scheme, frm_OfferMaster | Schemes/offers | None | Missing; free receipt quantity alone is not a scheme engine |
| frm_tally_export, WhatsApp/SMS | Exports/messages | None | Missing |
| frm_data_fetch, legacy sync | Upload/download flags/procedures | Existing edge preparation | Intentionally different, partial; no legacy migration/import or offline checkout |
| frm_restore, backup | SQL Server backup operations | Deployment runbook | Intentionally operator-managed PostgreSQL backups; restore drill still required |
| Remaining inventory forms | See legacy-inventory.json | Unmapped | Missing/Blocked until individually reviewed; do not infer parity from a form name |

## Calculations And Report Families

| Evidence | Formula / input | Pilot and verification |
|---|---|---|
| frm_purchase.cs:4089 (gridcalc) | quantity = cases * packing + loose + free | BottleQuantity.Total; source-derived vectors, not captured legacy outputs |
| frm_stocktransfer.cs:2846-2850 | FL/CS transfer = packing * cases + loose; NAI branches use ml instead | FL/CS only; no free bottles in transfer/breakage; NAI rejected |
| frm_purchase.cs:4171-4173 | floor(bottles/packing), bottles % packing | BottleQuantity.Split domain tests; UI keeps inputs and server snapshot |
| frm_purchase.cs:4095-4152 | Case and loose rate interactions; free-quantity/BEVCO/edit branches | Not implemented: do not flatten context-dependent pricing into a guessed formula |
| cls_conn.cs:500-519 | Selected year bounds; reject future date | New stock documents validate date/year and UTC today. This intentionally differs from desktop local-day semantics; transfers/breakage restricted to today until historical period locking exists |
| Stock function/report discovery | opening + receipts - sales + returns + transfer in - transfer out - breakage + other = closing | /liquor Stock Book, warehouse/date range, bottle units, independent ledger reconciliation tests. This is operational, not a statutory excise report |
| rep_sales*, brand/category/ml, bill/customer/return reports | Sales summaries and legacy grouping | Existing invoice history + today KPIs only; remaining reports Missing, no Crystal layout parity |
| rep_purchase*, tax/manufacturer/profit | Purchase/tax/cost summaries | Missing; receipt history is not a purchase register |
| rep_stock*, batch/valuation/BL/LPL/case | Stock/batch/cost/unit conversion | Added bottle stock book only. Batch, valuation, BL/LPL and case report layouts Missing/Blocked; no unproven LPL formula |
| rep_DailyStockBook*, Cry_DAILY_STOCK_RPT*, rep_excise*, Assam/online/offline | State/format/group-specific reports and portal totals | Blocked for parity: Crystal formulas, DB procedures/config and exported outputs not validated. No submission/upload |
| rep_daybook, ledger, TB, P&L, balance sheet, outstanding/BRS | Accounting reports | Missing accounting ledger; reports cannot be reconstructed from cash drawers |
| Daily summary, scheme, comparisons, quota, expiry | MIS | Missing/Blocked; see individual report inventory |

## Deliberate Safety Changes

- Permanent UUID/payload replay, tenant composite FKs, Serializable stock writers, append-only documents, atomic audit/outbox replace string-built SQL/global mutable state. No delete/edit/renumber API for committed stock documents.
- Product units become whole bottles when explicitly profiled; ordinary retail fractional quantities remain supported. Profiles cannot be assigned over fractional history. Pack/ml/class cannot change after stock history; use a new SKU. Existing generic catalog, GST and cost behavior is not silently reinterpreted.
- Transfers/breakage require today's UTC date and sufficient current stock. Historical issues need period controls and reconstruction before being enabled. Financial-year fields are operator-selected validation bounds, NOT an authoritative company/year master or close lock.
- Stock books use UTC ledger dates, at most 367 days per run, and current product descriptors. Document lines retain historical pack/ml/brand/class/code snapshots. No statutory status is implied by an excise-code string.
- Receipt/reversal commands remain online. Pending browser commands survive reload in the same tab, not browser closure/storage loss. Review authoritative document history before issuing a new UUID.

## Completion Gate

This is an initial reference-led stock slice, not a complete liquor product. Prioritize the modern workflows and release gates in PRODUCT_DIRECTION.md, not every legacy Missing row. Research unknown regulated behavior against official current sources. Source-derived tests must never be relabeled as live legacy golden-file comparisons. The user confirmed those outputs are unavailable; that limits parity claims, not ordinary feature delivery.
