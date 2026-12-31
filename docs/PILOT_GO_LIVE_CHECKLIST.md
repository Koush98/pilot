# Pilot Go-Live Checklist

Use this checklist before storing real customer data or charging a shop. A checked source-code item does not substitute for a successful production-host check.

## Implemented in the repository

- Demo data seeding, startup migration and public registration are separate API flags. The production environment example sets all three off; the Render blueprint remains a clearly labeled disposable demo.
- CI now includes web, backend, PostgreSQL and browser workflows, then creates a Linux handoff package on `master`. The package job applies its migration bundle twice to an empty CI database and starts the API in Production for readiness.
- Self-service password recovery sends a one-use, 30-minute link using the encrypted owner-console SMTP configuration. Requests are rate limited and do not reveal whether an email is registered.
- Daily PostgreSQL backup script and systemd timer templates are included. They verify dump readability and enforce local retention.
- The subscription page supports Razorpay and manual UPI/bank transfer workflows.
- The app already has a Pilot icon, web manifest and navy browser theme. A short supervised shop checklist is in `SHOP_PILOT_GUIDE.md`.

## Still required before a real shop

- Next.js is pinned to `16.5.2` and was built and tested in an isolated Linux container. Recheck current security advisories and run the release checks before deployment.
- Configure the purchased Hostinger VPS and PostgreSQL on the actual host; configure HTTPS, secret storage, firewall rules and monitoring. `render.yaml` is only a demo environment.
- Configure the daily backup timer and encrypted off-host copy, then complete and record a restore rehearsal from the real Hostinger backup. The repository cannot perform this without host access.
- Configure SMTP and verify reset delivery on the production domain. `PILOT_WEB_ORIGIN`, SMTP delivery and mail-provider restrictions must be checked from the Hostinger host.
- Configure external uptime/error alerting and verify that an API crash, DB outage, failed backup and failed email generate an operator alert.
- Use the actual thermal printer and scanner. Have the shop's accountant review invoices, GST treatment and reports; ask whether e-invoicing/IRN or e-way-bill integration is required.
- Complete an owner-led trial covering signup, item import, opening stock, purchase, billing, return, print and report reconciliation. Offline browser checkout is not implemented.
- Provide the real registered business name/address, support email, plan prices, refund/cancellation policy and privacy/legal wording before publishing marketing or legal pages. These details must not be invented.
- Add the first-run onboarding flow and Bengali/Hindi translations before promising them to shops.
