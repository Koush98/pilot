# Pilot cloud demo on Render

This Blueprint deploys all three demo components on Render: a static Next.js frontend, the .NET API, and Render PostgreSQL. It is a disposable demo environment, not a production system. Render's free API can sleep, and its free Postgres database has a 1 GB cap, expires after 30 days, and has no backups. Keep all data fictitious and export any demo data you need before expiry. See [Render's free-plan limits](https://render.com/docs/free).

## GitHub to Render deployment

1. Push or merge the cloud changes to the repository's `main` branch. GitHub Actions runs the backend/frontend checks, end-to-end browser flows, Linux package smoke check, Render static-export build, and the Render demo database bootstrap check.
2. In Render, create a Blueprint from this repository and select `main`. During the initial Blueprint setup, provide:
   - `DEMO_ADMIN_PASSWORD`: a unique password of at least 12 characters.
   - `PILOT_WEB_ORIGIN`: `https://pilot-cloud-demo-web.onrender.com` (without a trailing slash).
   - `NEXT_PUBLIC_API_BASE_URL`: `https://pilot-cloud-demo-api.onrender.com` (without a trailing slash).
3. Render creates its free Postgres database and wires its internal connection URL into the API. The API converts that PostgreSQL URL to the Npgsql connection-string form. The disposable demo explicitly enables automatic migration and public registration separately from `PILOT_DEMO_MODE`, which only controls demo identities/data.
4. Sign in at the Render frontend using `admin@example.test` and the demo password you entered. This account and its sample records are not merchant data.
5. On subsequent merges to `main`, Render uses `autoDeployTrigger: checksPass` for both services, so it waits for the linked GitHub checks to pass before rebuilding and deploying. This requires Render to remain connected to the GitHub repository and the CI workflow to publish check results for the commit.

If Render assigns a different `onrender.com` hostname, set the exact API URL in the frontend's `NEXT_PUBLIC_API_BASE_URL` and the exact frontend origin in the API's `PILOT_WEB_ORIGIN`, then redeploy. `NEXT_PUBLIC_API_BASE_URL` is embedded in the static frontend at build time. These values must be HTTPS origins without trailing slashes. Do not put secrets in `NEXT_PUBLIC_*` variables.

## Demo limitations and desktop parity

- The free API may sleep after inactivity and has limited CPU/RAM. The free Postgres instance is limited to 1 GB and expires after 30 days; there are no database backups. Free web services have ephemeral filesystems. [Render documents these limitations here](https://render.com/docs/free).
- The Render demo blueprint enables demo seeding, startup migration and public registration with separate flags. Never set `PILOT_DEMO_MODE=true` on a real merchant database. For Oracle VM production, leave startup migration and public registration off unless intentionally enabled, and apply the reviewed migration bundle as documented in `docs/DEPLOYMENT.md`.
- The demo registration page creates a separate shop tenant and owner account; registration is rate limited and only enabled in Development or explicit demo mode. There is no email verification yet, so keep this public sign-up limited to evaluation and add verified email/invitation controls before a paid production launch.
- Shop administrators can create staff accounts in Administration, add employee records in People, and record dated attendance with status and optional check-in/out times. Attendance changes are tenant scoped and audited.
- The cloud application includes POS, products and categories, inventory/opening stock, purchase receipts and returns, customer and supplier records/payments, reports, cash drawer, staff/attendance, settings, and GST preparation exports. Supplier dues and payment history are available in Accounts and Reports.
- GST support here calculates and exports period summaries for accountant review. It does not file GSTR returns or provide GST portal, e-invoice/IRN, or e-way-bill integration. The accounts screens track shop receivables/payables and tax summaries; they are not a full double-entry accounting package with a general ledger, trial balance, bank reconciliation, or financial statements.
- Treat this Render Blueprint as a demo until the deployment has paid always-on compute, a persistent managed database with independent tested backups, reviewed production migration/tenant provisioning, email verification and recovery, and merchant acceptance testing. Do not use the free demo database for customer records: it expires after 30 days and has no backups.
