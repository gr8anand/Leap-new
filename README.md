# Leap — Practice Cloud

A full-stack **UK accounting & CRM portal** for an accounting practice ("Leap") and its clients.
Leap staff (Leap-Admins and Leap-AccountManagers) onboard clients, run their bookkeeping data, and
**file VAT returns, end-of-year accounts (CT600) and Self Assessments to HMRC directly from the portal**.
Client users manage their own invoices, bills, expenses, contacts — plus a modern CRM and an
outsourcing-ready task hub.

Built with **Next.js 14 (App Router, Server Actions) + TypeScript + Tailwind CSS**, deployed to
**Vercel**, with data in **Neon (serverless Postgres)**.

---

## Modules

| Module | Who uses it | What it does |
|---|---|---|
| **Accounting** (always on) | Clients + Leap | Sales & purchase invoices, expenses, contacts, double-entry ledger, payments, reports (P&L, balance sheet, trial balance, ageing), VAT returns, filing centre |
| **CRM** (Leap-enabled) | Clients | Companies with **accounting periods, directors, secretary & metadata**, people, deals pipeline, activities; links into accounting contacts |
| **Outsourcing tasks** (Leap-enabled) | Clients + Leap | Task board assignable to internal staff **or outsourcing partner teams**, tracked open → in progress → review → done |
| Payroll | — | Reserved in the module system for future rollout |

### Roles

| Role | Capabilities |
|---|---|
| **Leap Admin** (`leap_admin`) | Everything: create clients & users, map account managers, enable modules, file to HMRC for any client |
| **Leap Account Manager** (`account_manager`) | Sees & files only for clients they are mapped to; full access to those clients' data and filings |
| **Client user** (`client_user`) | Their own company's workspace: bookkeeping, CRM, tasks, settings; can invite teammates |

---

## Quick start (local)

```bash
npm install
cp .env.example .env        # put a Postgres connection string in DATABASE_URL

npm run db:push             # creates all tables (db/schema.sql)
npm run db:seed             # optional: demo practice, client & data
npm run dev                 # http://localhost:3000
```

Any Postgres 14+ works locally (a plain `pg` pool is used automatically for localhost URLs).
In production on Vercel the **Neon HTTP driver** is used automatically.

### Demo logins (after `npm run db:seed` — change before going live!)

| Who | Email | Password |
|---|---|---|
| Leap Admin | `admin@leap.co.uk` | `LeapAdmin123!` |
| Account Manager | `sarah@leap.co.uk` | `LeapManager123!` |
| Client user | `james@acmetrading.co.uk` | `AcmeClient123!` |

---

## Deploying to Vercel + Neon

1. **Create a Neon project** (e.g. eu-west-2) and a database called `leap`.
2. Push this repo to GitHub — Vercel auto-deploys (Next.js is auto-detected; no `vercel.json` needed).
3. In **Vercel → Project → Settings → Environment Variables** add:
   - `DATABASE_URL` = your Neon **pooled** connection string (`...-pooler.../leap?sslmode=require`).
     (Or use the Vercel ↔ Neon integration, which sets it for you.)
   - `LEAP_HMRC_MODE` = `sandbox` (default anyway).
4. **Create the tables** — either:
   - paste `db/schema.sql` into the **Neon SQL editor** and run it, or
   - run `DATABASE_URL=... npm run db:push` from your machine.
5. Redeploy if you changed env vars. Done.

The schema is **idempotent** — safe to re-run when you upgrade.

---

## HMRC filing — how it works

- The portal computes VAT 9-box returns from posted invoices & expenses (invoice-date accounting),
  applies Corporation Tax rules (19% small-profits / 25% main rate with marginal relief) to period
  profit, and computes Self Assessment (2025-26 rates incl. dividend allowance & Class 4 NIC).
- Submission goes through the **HMRC gateway abstraction** (`src/lib/hmrc.ts`).
  By default `LEAP_HMRC_MODE=sandbox` returns realistic acknowledgements (receipt id, form bundle
  number, processing date) which are stored against each filing — the entire workflow is testable
  end-to-end with no external dependencies.
- **Going live**: real MTD VAT submission requires registering as software on the
  [HMRC Developer Hub](https://developer.service.hmrc.gov.uk/), client OAuth grants, and fraud-prevention
  headers; CT600/SA submission requires HMRC-approved software status. Implement the `live` branches
  in `src/lib/hmrc.ts` once approved — the rest of the portal is already wired for it.

---

## Architecture

```
src/
  app/
    login/                     # auth
    admin/                     # Leap Admin console (dashboard, clients, team, filing centre)
    portal/                    # client workspace (dashboard, sales, purchases, expenses,
                               # contacts, reports, vat, filings, crm/*, tasks, settings)
  actions/                     # Server Actions (mutations) — auth, admin, records, filings, crm, tasks
  components/                  # AppShell, UI kit, charts, invoice form/editor
  lib/
    db.ts                      # Neon HTTP on Vercel / pg locally, with tx() helper
    auth.ts                    # scrypt password hashing + cookie sessions
    access.ts                  # role & tenancy guards (client scoping, manager assignment checks)
    chart.ts                   # default chart of accounts (seeded per client)
    posting.ts                 # double-entry posting engine (invoices, payments, expenses, voids)
    reports.ts                 # trial balance, P&L, balance sheet, ageing, dashboard series
    vat.ts                     # quarterly periods (stagger-aware) + 9-box computation
    filings.ts                 # CT600 & Self Assessment computations
    hmrc.ts                    # HMRC gateway (sandbox/live)
db/schema.sql                  # full Neon schema (30 tables) — idempotent
scripts/
  db-push.mjs                  # apply schema.sql
  db-seed.mjs                  # demo data
  e2e-engine.mjs               # accounting engine integration test (29 assertions)
  e2e-filing.mjs               # VAT/CT600/SA filing pipeline test
  local-test.mjs               # embedded Postgres for local testing
```

### Accounting engine

Every posted document writes balanced **double-entry journals**:

| Event | Debit | Credit |
|---|---|---|
| Sales invoice | Debtors (gross) | Income accounts (net) + VAT control (output VAT) |
| Purchase invoice | Expense accounts (net) + VAT control (input VAT) | Creditors (gross) |
| Customer payment | Bank | Debtors |
| Bill payment | Creditors | Bank |
| Expense | Expense account (net) + VAT control | Bank |
| Void | journal entries removed and payments deleted | |

All reports read exclusively from journals, so the ledger always ties out
(`assets = liabilities + equity` is asserted in the test suite).

### Security model

- Server-side sessions (HTTP-only, SameSite=Lax cookies), scrypt password hashing.
- Every page & action runs through `requireUser / requirePractice / requireClientScope`:
  client users are hard-locked to their own client; account managers only see/file clients
  they are mapped to; admins see everything.
- Audit log table records client creation, filings, module changes, user management.

---

## Roadmap hooks already in place

- **Outsourcing module**: `partner_teams` + `tasks` + `task_events` tables and a working task board —
  extend with partner logins, SLA timers and notifications.
- **Payroll module**: reserved module flag.
- **Bank feeds**: `bank_accounts` / `bank_transactions` tables exist for import & reconciliation.
- **Multi-practice**: `practice` table ready for future white-labelling.

## Tests

```bash
DATABASE_URL=postgres://... npm run db:push
npx tsx scripts/e2e-engine.mjs    # 29 assertions over the ledger/VAT/CT/SA engine
npx tsx scripts/e2e-filing.mjs    # full filing pipeline against seeded data
```

---

## Important notes for production

1. Change all seeded passwords / drop seed data before real use.
2. Add rate limiting & CSRF hardening if you expose the portal widely (Next Server Actions are
   same-origin POST-only today).
3. Back up Neon (point-in-time restore) and store the `audit_log`.
4. Review HMRC fraud-prevention header requirements before live filing.
