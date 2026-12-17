# Pilot cloud demo on Render

This Blueprint deploys all three demo components on Render: a static Next.js frontend, the .NET API, and Render PostgreSQL. It is a disposable demo environment, not a production system. Render's free API can sleep, and its free Postgres database has a 1 GB cap, expires after 30 days, and has no backups. Keep all data fictitious and export any demo data you need before expiry. See [Render's free-plan limits](https://render.com/docs/free).

## GitHub to Render deployment

1. Push or merge the cloud changes to the repository's `main` branch. GitHub Actions runs the backend/frontend checks, end-to-end browser flows, Linux package smoke check, Render static-export build, and the Render demo database bootstrap check.
2. In Render, create a Blueprint from this repository and select `main`. During the initial Blueprint setup, provide:
   - `DEMO_ADMIN_PASSWORD`: a unique password of at least 12 characters.
   - `PILOT_WEB_ORIGIN`: `https://pilot-cloud-demo-web.onrender.com` (without a trailing slash).
   - `NEXT_PUBLIC_API_BASE_URL`: `https://pilot-cloud-demo-api.onrender.com` (without a trailing slash).
3. Render creates its free Postgres database and wires its internal connection URL into the API. The API converts that PostgreSQL URL to the Npgsql connection-string form, applies EF migrations, and seeds the disposable demo catalog because `PILOT_DEMO_MODE=true`.
4. Sign in at the Render frontend using `admin@example.test` and the demo password you entered. This account and its sample records are not merchant data.
5. On subsequent merges to `main`, Render uses `autoDeployTrigger: checksPass` for both services, so it waits for the linked GitHub checks to pass before rebuilding and deploying. This requires Render to remain connected to the GitHub repository and the CI workflow to publish check results for the commit.

If Render assigns a different `onrender.com` hostname, set the exact API URL in the frontend's `NEXT_PUBLIC_API_BASE_URL` and the exact frontend origin in the API's `PILOT_WEB_ORIGIN`, then redeploy. `NEXT_PUBLIC_API_BASE_URL` is embedded in the static frontend at build time. These values must be HTTPS origins without trailing slashes. Do not put secrets in `NEXT_PUBLIC_*` variables.

## Demo limitations and desktop parity

- The free API may sleep after inactivity and has limited CPU/RAM. The free Postgres instance is limited to 1 GB and expires after 30 days; there are no database backups. Free web services have ephemeral filesystems. [Render documents these limitations here](https://render.com/docs/free).
- The Render demo flag deliberately enables automatic schema migrations and demo seeding. Never set `PILOT_DEMO_MODE=true` on a real merchant database.
- The demo registration page creates a separate shop tenant and owner account; registration is rate limited and only enabled in Development or explicit demo mode. There is no email verification yet, so keep this public sign-up limited to evaluation and add verified email/invitation controls before a paid production launch.
- Shop administrators can create staff accounts in Administration, add employee records in People, and record dated attendance with status and optional check-in/out times. Attendance changes are tenant scoped and audited.
- This cloud application has POS, products, inventory, purchase receipts, customer records, returns, cash drawer, people and liquor workflows. It still does not match every desktop workflow: supplier payment balances, the desktop reports/settings/accounting screens, and desktop purchase tax treatment need implementation and acceptance work.
- It is not ready for live customer bills, inventory, GST filing or accounting. Production needs paid always-on services, persistent managed database capacity with independent verified backups, reviewed migrations, merchant provisioning, and acceptance testing.
