# People Foundation And Product Realignment

Date: 2026-10-23. The user clarified a modern universal commerce product, not a Madhushala clone: retail + liquor first, West Bengal initial jurisdiction, shared HRMS and later hotel/other verticals. `PRODUCT_DIRECTION.md` records the governing direction and source-backed discovery. No WB compliance adapter or all-India excise certification is claimed.

## Delivered

- Updated product concept, implementation prompt, roadmap context, README and reference gap register so future tasks do not revert to retail-only launch or one-to-one legacy cloning. Historical milestone results are retained.
- Shared People directory: employee code/name, work location, job title, joining date and active/inactive employment status. Search and active-status filtering, 20-row pagination, responsive table, native modal editor, loading/error/empty states and same-tab pending-command recovery.
- Dedicated ManageEmployees permission for all directory and location reads/writes. One-time migration copy from ManageUsers; no cashier grant, no ongoing startup reset of role choices.
- Tenant-owned locations, normalized code uniqueness, permanent create UUID/payload replay, optimistic edit versions and atomic sanitized audit/outbox. No hard deletion and no creation of login users or automatic credential/access changes.
- `EmployeeService`, Employee entity/mapping and migration `20261022204114_PeopleDirectory`; `/people` page, browser API types, dashboard navigation, PostgreSQL `PeopleTests` and Playwright `people.spec.ts`.

## API

- `GET /api/v1/people/locations`: tenant work-location options.
- `GET /api/v1/people/employees?q=&isActive=&page=`: directory, fixed page size 20.
- `POST /api/v1/people/employees`: permanent ClientGeneratedId plus Fields; returns the existing employee on identical replay (current record if later edited).
- `PUT /api/v1/people/employees/{id}`: expected Version plus Fields. Stale requests return 409. After a lost edit response, retry cannot apply a second edit because the old version conflicts; refresh to review the authoritative record.

Fields: Code (1-32 ASCII letters/digits/hyphen/underscore), DisplayName (1-160), tenant LocationId, JobTitle (0-100), JoinedOn (1900 onward) and IsActive. Future joining dates are supported for onboarding. Employees are not login accounts; location assignment is employment metadata, not authorization scope. Tenant employee mutations serialize with bounded concurrency retries. An inactivated employee's code remains reserved.

## Verification

Commands: `dotnet build UniversalCommerce.sln -m:1 --no-restore`, `dotnet test UniversalCommerce.sln -m:1 --no-build --no-restore`; in apps/web, `npm test`, `npm run build`, `npm run test:e2e`; EF `migrations has-pending-model-changes --no-build` with explicit connection.

Tests cover create replay and changed-payload rejection, duplicate code concurrency, edit/status persistence, stale-version conflict, filtering, real foreign-tenant employee/location isolation, cashier denial, invalid input rollback, sanitized audits and unchanged user-account count. Browser coverage creates/edits/inactivates/searches and reloads an employee, with desktop/tablet/mobile screenshots and modal checks.

Verified results: solution build passed with zero warnings/errors; all 83 backend tests passed (25 domain, 2 fast integration, 43 PostgreSQL, 13 SQLite edge). All five frontend calculation tests passed. EF reported no pending model changes; single-worker Release API publish passed. Final production web build and TypeScript checks passed. All six standalone Chromium browser flows passed against the polished build in 43.9 seconds. No page-width overflow at 1366, 768 and 390 pixels; People directory and mobile editor screenshots were visually inspected. Wide tables intentionally scroll within their container. Test evidence stays ignored under `apps/web/test-results/`.

The first verification attempts found a test-helper compilation typo, a standalone preview build lock, a liquor test fixture collision with prior local demo data, and a refund-replay assertion that could precede the network response. These were fixed; no production permission or transaction safeguard was disabled. Test fixtures now use unique references and replay assertions wait for the response.

Local preview smoke checks: API `/health/ready` returned ready/postgres; `/people` and `/liquor` returned HTTP 200. Preview is running at `http://localhost:3000/people` (sign-in required). These checks are not a production rollout or remote CI verification. Changes remain uncommitted/unpushed.

## Limits

This is an HRMS foundation only. No attendance, shifts, leave, payroll, salary/advances, statutory deductions, biometric integration, employment-document storage or self-service is delivered. No sensitive salary/identity data is added. No automatic coupling of employment status and access: administrators must separately manage login accounts. Employee UUID/code/location/status audit metadata still requires restricted access and retention controls.

The initial directory uses tenant-wide ManageEmployees, not per-location HR access or field-level permissions. It is not a complete HR security/retention system. All prior liquor changes remain part of the uncommitted workspace and retain their own verification report. No production deployment, government submission, commit or push is performed by this document.
