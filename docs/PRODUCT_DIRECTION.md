# Product Direction: Retail, Liquor And People

## First customers: hardware and electrical shops

Updated 2026-12-14 from the owner's latest direction. The first two customers are hardware and electrical shops; this priority supersedes the earlier liquor-first launch sequence below. The long-term product remains a shared platform for multiple business sectors, including liquor. Existing liquor and people work remains available but is not a prerequisite for the first hardware/electrical pilot.

The first release must support a simple, khata-like daily workflow that people with limited literacy or computer experience can use: recognizable actions, large clear controls, minimal decoration, familiar language, and guided tasks. Language, device, and accessibility choices must be validated with the two merchants rather than assumed. Test real workflows with them before release.

- **Items and stock:** create products manually or import a customer-supplied CSV when it becomes available. Review the import, identify row errors and duplicates, and avoid silently changing stock. Support the units and pack conversions the merchants actually use.
- **Purchases:** record supplier invoices from different companies, their line items and tax details, receive stock, and track supplier dues and payments. Do not assume a common supplier invoice format or automatically extract invoice data without a separately validated workflow.
- **Sales and credit:** create easy-to-read bills, record full or partial payment and customer credit (udhaar), and show outstanding balances and subsequent payments in a clear ledger. Returns, corrections and payments must preserve a reliable audit trail and never duplicate a financial transaction on retry.
- **Bulk interfaces:** provide tenant-scoped, permission-checked bulk APIs for product creation and for purchase and sales workflows. Define validation, duplicate handling, transaction boundaries, idempotency and per-row results before implementation; a failed or retried batch must not silently duplicate stock or bills.
- **GST:** capture configurable product and invoice tax information and provide accountant-friendly registers and exports. Filing frequency and taxpayer scheme must be confirmed for each merchant. Do not claim automated filing or tax compliance until the relevant rules, integration and reconciliation are independently verified.

The repository now contains purchase, supplier payment, customer account, product CSV and bulk transaction workflows. Their presence alone does not establish that they meet each merchant's requirements: validate accounting, retry behavior, permissions and reconciliation with representative shop data before treating them as accepted.

### One-month merchant pilot

Run a supervised one-month pilot with the first two hardware/electrical customers after their essential billing, stock, purchase and credit workflows are implemented and tested. No start date has been agreed. Validate the customer receivables ledger and repayment reconciliation with each merchant before relying on it for customer debt. Confirm each shop's GST scheme and have its accountant review invoice and tax outputs before use for actual business.

Measure each shop's active days, bills and line items, purchases, products, credit transactions, peak concurrent use, service interruptions, merchant feedback and support needs. Record database size at the start and weekly, including tables and indexes; distinguish shared database overhead from merchant-attributable growth. Use the measured growth and business activity to estimate a range for one year, allowing for indexes, audit/outbox history, returns and seasonal variation. One month is an observation, not a guarantee of annual usage or storage sufficiency.

Before using real customer data, configure tenant isolation, secure access, reliable hosting, monitored capacity, independent backups and a tested restore. Agree with the merchants on the pilot's scope, support, data handling and how they will continue operating during an outage. Free-tier limits and service terms must be checked at deployment time; a free plan is not a promise of availability or automatic backups. Demonstrations can use synthetic data before these conditions are met.

Updated 2026-10-23 following the user's explicit clarification. This direction supersedes the old retail-only launch sequencing and the assumption that Madhushala parity is the product objective. It does not erase historical implementation/verification reports.

## Product Contract

Build one modern, user-friendly commerce platform, initially serving **retail and liquor**, with **shared HRMS**, followed by hotels and other verticals. Madhushala is a domain reference for experienced shop operations, not a UI template, technology mandate or exhaustive acceptance checklist. Keep proven business invariants; improve awkward workflows. Do not copy accidental restrictions or obsolete implementation choices merely for parity.

Use one tenant/location/terminal/catalog/inventory/sales/payments/security/reporting core. Vertical-specific extensions add relevant data and policies without duplicating the POS or showing every industry screen to every merchant. Current generic dashboard navigation is not yet business-mode onboarding or feature entitlements; those remain deliverables.

## First Release Scope

| Area | Target experience | Current boundary |
|---|---|---|
| Retail | Fast scan/search billing, holds, split payment, returns, customer and stock workflows | Implemented core; offline checkout, supplier accounting and richer receiving still incomplete |
| Liquor | Brand/size/pack-aware catalog and billing, receiving, stock count/transfer/loss, licence context and compliant reporting | First stock/profile slice implemented; not compliance-certified or a full commercial liquor launch |
| HRMS / People | Employee directory, location/job assignment, joining/status, attendance, shifts, leave and later payroll | Employee-directory foundation added in this increment; later functions must not be advertised as implemented |
| Shared operations | Company/location onboarding, permission-scoped workspaces, audit, cash reconciliation, backups and support | Foundation exists; onboarding, entitlements and production readiness remain incomplete |
| Later verticals | Hotel rooms/reservations/folios, then other justified vertical packs | Not started |

## West Bengal First

The user confirmed West Bengal as the first state. The precise retail licence type has **not** been confirmed. An FL off-shop is a provisional planning scenario, not a configured entitlement or legal determination. ON-premise/bar, CS/CFS, beer/wine/LAB, wholesale and supplemental licences must not inherit one guessed rule set.

Official sources reviewed 2026-10-23:

- [WB Excise licence categories](https://excise.wb.gov.in/FAQ/category_licen.aspx) lists several retail categories, including FL/CS/beer-wine-LAB and supplemental permissions. Use this to discover supported categories, not as a complete current licence-condition checklist.
- [WB Excise e-governance overview](https://excise.wb.gov.in/CommonUser/egovernance.aspx) describes licensee identity, permits/passes, consignment receipt and brand/pack-wise daily sales services. This establishes workflow areas to research; it is not an API contract or authority to automate submissions.
- [WB Finance / BEVCO overview](https://finance.wb.gov.in/Fin_New/Pages/Dir_Bevco.aspx) describes registered brands and retailers linked to depots. Detailed applicability, current price/tax schedules and merchant-specific conditions require current orders and licence review.

Build an effective-dated, state/licence-aware policy boundary. The generic liquor stock book, FL/CS profile labels, manual reference fields and GST calculator are **not** a WB compliance adapter. Validate category mappings, item/pack identifiers, permitted supply, pricing/tax, stock/loss treatment, periods and exact report format before enabling a claimed compliant workflow. Obtain lawful integration access and reconciliation/acknowledgement handling before any submission. No all-India excise knowledge or automatic compliance claim is made.

## UX Requirements

- Everyday work uses recognizable tasks: Sell, Receive stock, Transfer, Record loss, Count stock, Close shift and Manage team. Avoid exposing legacy form names or technical document types as the primary workflow.
- Barcode-first billing, keyboard access, predictable focus, explicit quantity/pack units, clear totals, preview-before-posting and recoverable drafts. Pending financial requests preserve the original UUID instead of silently duplicating transactions.
- Progressive disclosure: common fields first, purchase/excise references when relevant, advanced policies in settings. Show status and reconciliation exceptions, not decorative dashboards or instructional text replacing usable controls.
- Employees are not login accounts. An HR record must not grant access, assign a security role, revoke credentials on its own, or expose salary/identity documents to cashiers. Location assignment is employment metadata, not security scope.

## Delivery Order And Acceptance

1. Align the product direction and retain legacy evidence as optional domain/test references. Deliver a separately permissioned employee-directory foundation; verify tenant isolation, stale edits, duplicate codes and no implicit login creation.
2. Add company/location business-mode onboarding and WB licence settings. Confirm licence category and applicable current orders before regulated policy implementation. Define named user journeys and review actual desktop/mobile screens.
3. Complete shared suppliers/receiving, purchase returns, stock counts, rate history and fiscal/business-day controls, with liquor-specific pack/batch/MRP needs implemented in appropriate modules. Keep financial purchase invoices distinct from quantity receipts.
4. Deliver verified WB policy/report adapters and lawful import/export integrations. Reconcile by item/pack/date/licence and retain failed/pending acknowledgement states. Merchant trial and specialist review are release gates.
5. Extend HRMS with attendance/shifts and leave; payroll/advances/commissions and statutory integrations follow separately verified rules. No hard-coded Indian payroll/legal assumptions.
6. Complete deployment/security/restore/support readiness and supervised merchant trials for both retail and the supported WB liquor category. Hotels and other verticals follow after these launch gates.

Tests should use domain invariants, documented requirements and current verified policy fixtures. Legacy source/output comparisons are useful where available but are not mandatory blockers for unrelated modern features. Missing old database backups prevent claims of legacy output parity, not ordinary product development. Unknown regulated behavior must still be researched, never invented.
