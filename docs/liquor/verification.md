# Madhushala Reconciliation: Tranche 1 Verification

Date: 2026-10-23 (user timezone). This report covers the first source-led implementation, not full liquor-shop readiness or completion of all legacy workflows.

Subsequent product clarification: Madhushala is reference material, not a cloning/parity objective. Current delivery priorities follow `../PRODUCT_DIRECTION.md`: retail + liquor first, West Bengal initial jurisdiction, shared HRMS, hotels/others later. The evidence and test results below remain historical verification of this stock slice; missing old outputs do not block unrelated new product features.

## Evidence

- Read-only source: `E:\Madhusala POS\Madhushala Ultimate` and its companion discovery/traceability documents. The legacy files were not executed or edited.
- `legacy-inventory.json`: 84 frm-prefixed C# form sources and 165 Crystal report files, with individual SHA-256 hashes. 44 forms have explicit initial Pilot mappings; 40 remain Unknown/not individually mapped. This inventory is coverage/provenance, not a claim that every form was individually reverse-engineered. All 165 report outputs remain independently unverified.
- `frm_purchase.gridcalc` at line 4089 proves `cases * packing + loose + free`. Lines 4171-4173 show floor/remainder conversion. `frm_stocktransfer` lines 2846-2850 distinguish NAI ml-unit conversion from FL/CS packing; only the latter is implemented.
- `cls_conn.date_check` lines 500-519 validates selected year and prevents future dates. New documents keep those checks but use explicit UTC dates. Backdated transfer/breakage is deliberately blocked until period controls exist.
- The prior stock-rule discovery and direct transfer/breakage writes establish receipt/in/out/loss effects. The operational stock book reconciles these against Pilot's immutable ledger.
- The user explicitly confirmed database backups and exported legacy outputs are unavailable. No test is represented as an independently captured legacy-output comparison. Crystal/statutory and database-dependent parity remain unverified.

## Implementation

- `/liquor`: item profiles, quantity stock receipts, transfers, breakage, retained document review and operational stock book with JSON download. Dashboard navigation added.
- `LiquorProduct`, `LiquorStockDocument`, `LiquorStockLine` and migration `20261022201821_LiquorStockWorkflows`. Composite tenant FKs, product/profile uniqueness, tenant/command uniqueness, historical pack/ml/class/brand/code snapshots and optimistic profile edits.
- `LiquorService`: reason/references, active processing terminal at source location, same-organization transfer boundary, selected date/year validation, sufficient stock, whole-bottle quantities and receipt-only free bottles. Serializable transactions, shared stock locks, permanent request hash replay and atomic audit/outbox/ledger persistence.
- Shared checkout/held-cart, returns, opening and adjustment paths prevent fractional quantities for explicitly profiled bottle products. Checkout cannot bypass stock by disabling tracking on a profiled item. Profile assignment refuses fractional history; pack/ml/class cannot change after ledger history. Generic retail fractional quantities remain supported.
- PurchaseReceipt means receipt of quantities, not a financial purchase invoice. No rate/tax/cost, supplier account, batch stock, purchase return, state report or external portal integration is invented.

## Tests And Commands

- Domain vectors: 2 cases + 3 loose + 1 free at pack 12 = 28; additional packing/free/loose-over-pack and split/rejection cases. Expected values come from source arithmetic, not legacy report exports.
- PostgreSQL end-to-end: receive 28, transfer 12, break 2, sell 3; source closes at 11, destination at 12, combined stock at 23. Replay does not duplicate stock; changed payload conflicts; historical pack remains unchanged.
- Concurrent last-bottle issues and identical receipt commands; insufficient-stock and partial-document rollback; genuine foreign-tenant warehouse isolation; cashier denial, future/out-of-year date and fractional checkout/opening/adjustment rejection.
- Browser: create a profile, receive 28 using cases/loose/free, break 2, verify closing 26 and persistence across reload. Desktop/tablet/mobile evidence under ignored `apps/web/test-results/`.

Commands: `dotnet build UniversalCommerce.sln -m:1 --no-restore`; `dotnet test UniversalCommerce.sln -m:1 --no-build --no-restore`; in apps/web, `npm test`, `npm run build`, `npm run test:e2e`; EF `migrations has-pending-model-changes --no-build` with explicit local connection.

Final results:

- Solution build passed with zero warnings/errors. All 80 backend tests passed: 25 domain, 2 fast integration, 40 PostgreSQL and 13 SQLite edge tests. All five focused liquor PostgreSQL tests also passed separately before the full rerun.
- All five frontend calculation tests passed. The production Next build/TypeScript checks passed. All five standalone Chromium browser flows passed in 40.1 seconds, including downloaded stock-book JSON content verification.
- No page-width overflow at 1366, 768 or 390 pixels; desktop and mobile liquor screens were visually inspected. Wide stock/document tables intentionally scroll within their containers.
- EF reported no pending model changes. Single-worker API Release publish succeeded. Local API readiness returned ready/postgres and `/liquor` returned HTTP 200. Preview: `http://localhost:3000/liquor` (sign-in required). No production deployment or remote CI run was performed for these uncommitted changes.

The initial browser run caught a post-commit DTO ordering translation failure; ordering was moved before projection for item/warehouse queries. An initial concurrent verification run also timed out opening a PostgreSQL connection in an existing sync test. A premature test rerun overlapped a build, loaded stale output and caused Windows file locks; the subsequent completed build was clean. Final tests were rerun after the build, with backend and browser verification separated; all passed. No failed attempt has been counted as passing evidence.

## Outstanding Work

The full mapping is `workflow-map.md`. Significant Missing items remain: licensed company/year settings and day locks, named rates/MRP history, purchase cost/tax and supplier accounting, purchase returns, batch billing, excise catalogue/report mapping and aggregation, government exports, full stock/valuation/BL/LPL/accounting reports and migration. These require additional implementation and source investigation, not just access to a backup. Independent golden-output acceptance additionally needs legacy outputs when available.

No production deployment, liquor-tax compliance certification or complete Madhushala replacement is claimed. No files outside Pilot were modified. This tranche has not been committed or pushed as part of this request.
