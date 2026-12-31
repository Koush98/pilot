# Phase 4 and 5 release gates
The queue and CSV helpers are foundations only, not enabled product features.

## Offline
Persist immutable sale commands before transmission. Bind replay to authenticated tenant, cashier and terminal; never persist bearer tokens. Browser storage is not an authorization boundary. Minimize personal data and define shared-device retention. Replay through existing idempotent completion API; acknowledge only after authoritative success. Serialize replay across tabs; reconcile ambiguous outcomes and stock/price conflicts. Never issue a final GST invoice number offline without a separately reviewed compliant numbering design. Provisional receipts must be explicitly marked. Service worker must not cache authenticated API responses. Test reload, browser restart, two tabs, expired sessions, tenant switch, server commit followed by lost response, and storage failure.

## Exports
Use existing server-side authorization and tenant-scoped queries. Export consistent snapshots, paginate large data sets, audit requests and protect download links. CSV is not native XLSX. Implement XLSX separately. Tally XML requires verified ledger mappings and import tests; GST JSON requires the applicable official schema and reconciliation. Never label generic JSON as filing-ready. Test cross-tenant denial, spreadsheet formula injection, Unicode, large exports, totals and restore procedures.
