# Pilot desktop architecture

## Scope and constraints

First release: one Windows computer in one hardware or electrical shop, with local operation when offline. Sales, inventory, purchases, customer credit and backups must remain usable without an internet connection. Multiple computers writing concurrently, mobile access and remote management are later releases and must not be implied by the first edition.

## Intended shape

```text
Windows WPF shell / simple billing screens
             |
     application use cases
             |
      domain business rules
             |
  local persistence and backup adapters
             |
      SQLite database on local disk

Future: a separately designed sync adapter <-> cloud API <-> PostgreSQL
```

The checked-in Windows app renders native WPF XAML and connects to a local SQLite catalog through `Pilot.Local` services. The cloud application is a separate product and is not connected to this local database. The current artifact remains a development preview; the release script creates a self-contained unsigned Windows build only after tests pass. There is no installer, signing, updater or cloud sync.

## Code sharing

The existing domain calculations can be reviewed for reuse as pure business logic. The cloud application services currently depend on EF Core, PostgreSQL-specific transactions and locks, tenant context and cloud infrastructure. They cannot simply be pointed at SQLite. Extract provider-independent rules behind explicit interfaces; implement local transactions and migrations separately; verify identical monetary calculations with shared test cases. Preserve existing cloud behavior and tests during extraction.

## Data and money

Use SQLite on a local filesystem with foreign keys enabled, explicit transactions, schema versioning, migrations and appropriate durability settings. Never put the active database on a shared network folder. Use exact decimal/fixed-point representations and explicit rounding rules suitable for SQLite; do not silently convert financial values to floating point. Use immutable invoice and tax snapshots, a stock movement ledger and a receivables ledger with auditable corrections. Returns must reverse quantities and allocate tax and repayments correctly. Determine how customer credit limits, opening balances, supplier payments and tax-inclusive prices work with the actual shop before releasing those functions.

Store application data outside the installation directory, under a per-shop location with appropriate Windows permissions. An installer, updates and uninstall must not delete or overwrite business data. Customer data, backups and logs require access control; define encryption and key recovery before promising encrypted backups.

## Backups and recovery

The preview uses SQLite's online backup mechanism, verifies backup integrity, creates a same-computer copy at launch and every four hours while open, and allows manual save to a separate location and restore with a safety copy. It does not guarantee an external drive is present, encrypt backups, verify a restore by reopening an isolated copy, or provide off-device automation. Same-computer backups do not protect against disk loss. Before release, add and test external-destination monitoring, restore verification, retention, disk-full handling and access control.

## Future cloud integration

Start with one authoritative local database. Introduce stable IDs, versioned change records, durable upload acknowledgements and explicit conflict handling before enabling synchronization. Define ownership, duplicate prevention, data migration, device identity and reconciliation for invoices, stock, credit and returns. Cloud backup and two-way synchronization are separate products; neither is implemented. Never promise that existing cloud and local databases can merge automatically.

## Security and operations

Design local user authentication and roles, password recovery, audit log integrity, Windows data permissions, safe error logging and tested update/rollback. Subscriptions require a documented offline grace period and must never destroy or lock away customer data. Determine licensing behavior and terms before implementation. Print/export and backups need explicit access control. Sign installers and releases when distribution is ready.
