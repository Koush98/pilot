# Hardware retail foundation

Status: pure domain conversion helper only; not wired into checkout. EF Core migrations are the schema authority. Do not run standalone SQL against production.

## Proposed model
- ProductUnit: tenant/product IDs, unit code, factor to immutable base unit, whole-package flag, active flag, version. Unique tenant/product/unit; positive factor; tenant-qualified foreign keys.
- ProductUnitPrice: tenant/product/unit, retail or contractor tier, currency, amount, version. Server selects authorized tier.
- Sale and purchase line snapshots: entered quantity, unit code, factor, base quantity, price, tax. Existing rows retain their original meaning; migrate only after verifying current precision.
- Contractor: separate identity and commission ledger; customer receivable stays with invoice customer. Commission entries append-only with reversal references and idempotency.
- Project estimate: tenant/customer/site, version, status, lines. Estimates are non-tax documents and do not post stock; deliveries and returns require separate stock documents and GST review. Final invoice links source documents once, atomically.
- Serial item: tenant/product/serial unique, warehouse, status, purchase and sale references, warranty dates. Lock serial on sale; returns update state transactionally.

## API proposal
GET /api/v1/products/{id}/units; PUT /api/v1/products/{id}/units with version and catalog permission.
Checkout line extension: unitId, quantity, expectedUnitVersion; server resolves factor and price, never trusts client base quantity. Legacy lines without unitId retain existing behavior.
Use existing tenant claims, serializable checkout, command UUID, invoice sequence and inventory ledger. Returns use original snapshots, not current conversions.

## Release gates
Inspect EF model and existing numeric precision before migrations; test mixed units, concurrent sales, insufficient stock, stale factors, tenant isolation, replay, purchase and partial returns. Do not enable UI until integration tests pass.
