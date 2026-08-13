# Setting up Self Assessment & End-of-Year Accounts (CT600) filing via the Leap Portal

> **Starting with VAT instead?** See **[VAT filing — step-by-step setup & first submission](vat-filing-guide.md)** —
> it's the quickest flow to get live: no accounting periods, UTR or iXBRL needed.

This guide explains, step by step, how to configure and use the Leap Practice Cloud portal to
prepare and file **Self Assessment (SA100)** returns and **end-of-year Corporation Tax (CT600)**
returns to HMRC on behalf of clients.

Everything below matches the actual portal implementation (`src/actions/filings.ts`,
`src/lib/filings.ts`, `src/lib/hmrc.ts`, `src/app/portal/filings/page.tsx`,
`src/app/admin/filings/page.tsx`). In the default **`LEAP_HMRC_MODE=sandbox`** mode every
submission returns a realistic HMRC acknowledgement (receipt ID, form bundle number, processing
date) that is stored against the filing — so the whole workflow is testable end-to-end with no
external dependencies. Section 7 explains what is needed to go live.

---

## 1. Who can do what (role permissions)

| Task | Leap Admin (`leap_admin`) | Account Manager (`account_manager`) | Client user (`client_user`) |
|---|---|---|---|
| Create clients / users / assign managers | ✅ | ❌ | ❌ |
| Create an accounting period | ✅ | ✅ (assigned clients only) | ❌ |
| Prepare a CT600 draft from a period | ✅ | ✅ (assigned clients only) | ❌ (see note) |
| Create a Self Assessment draft | ✅ | ✅ (assigned clients only) | ✅ (own company only) |
| **Submit** CT600 / SA to HMRC | ✅ any client | ✅ assigned clients only | ❌ |
| See HMRC receipts / audit trail | ✅ | ✅ assigned clients only | ✅ own filings |

Notes:

- **Client users can create SA drafts but cannot file them** — the "File with HMRC" button only
  renders for practice staff (`scope.practice`). The year-end flow is practice-only: a client user
  sees "Your Leap account manager prepares and files the year-end accounts."
- Account managers are hard-scoped to clients in the `client_account_managers` table — everything
  they see and file is restricted to those clients.
- All actions are guarded server-side by `requireClientScope()` / `requirePractice()` /
  `requireAdmin()` and every draft/submission is written to the audit log.

---

## 2. Phase 0 — Install, run, deploy (one-time)

If the portal is not yet running anywhere, do this first:

```bash
npm install
cp .env.example .env          # put your Postgres connection string in DATABASE_URL
npm run db:push               # creates all 30 tables (db/schema.sql — idempotent)
npm run db:seed               # OPTIONAL: demo practice + client (Acme Trading Ltd)
npm run dev                   # http://localhost:3000
```

For production (Vercel + Neon):

1. Create a **Neon** project and database (e.g. `leap`).
2. Push the repo to GitHub — Vercel auto-deploys (Next.js is auto-detected).
3. In Vercel → Project → Settings → Environment Variables add:
   - `DATABASE_URL` = your Neon **pooled** connection string (`...-pooler.../leap?sslmode=require`)
   - `LEAP_HMRC_MODE` = `sandbox` (this is the default anyway)
4. Create the tables (Neon SQL editor with `db/schema.sql`, or `DATABASE_URL=... npm run db:push`).
5. Redeploy after changing env vars.

Demo logins after seeding (change before going live):

| Who | Email | Password |
|---|---|---|
| Leap Admin | `admin@leap.co.uk` | `LeapAdmin123!` |
| Account Manager | `sarah@leap.co.uk` | `LeapManager123!` |
| Client user | `james@acmetrading.co.uk` | `AcmeClient123!` |

---

## 3. Phase 1 — Practice configuration (admin, one-time per client)

Before any filing can happen, the client record must carry the HMRC identifiers the gateway needs.

1. **Log in as the Leap Admin** (`admin@leap.co.uk` / `LeapAdmin123!` after seeding).
2. Go to **Admin → Clients → New client**.
3. Fill in at least:
   - **Name** (e.g. "Acme Trading Ltd")
   - **Company number** (Companies House number)
   - **Corporation Tax UTR** — the 10-digit Unique Taxpayer Reference. This is what
     `submitCt600()` sends (`/corporation-tax/utr/{utr}/returns`).
   - **VAT number** (leave blank if not VAT-registered)
   - **Accounting reference month** (defaults to 3 = March year end)
4. Save. The portal creates the client, its default chart of accounts, and the **accounting**
   module (enable **CRM** here too if you want the CRM/companies data).
5. **Map an account manager** to the client (Admin → Clients → the client → assign manager).
   Without this mapping an account manager cannot see or file for that client.
6. **Create the client's users** (Admin → Clients → the client → add user): email, password,
   full name, role `client_user`. These people log into the portal workspace.

> **Why this matters for filing:** the CT600 submission reads the UTR from the `clients` table
> (`SELECT utr FROM clients WHERE id=$1`). If it is missing, the gateway is called with `"n/a"`
> and in sandbox mode you'll get a receipt anyway — but in live mode the submission would fail.
> The SA form asks for the taxpayer's UTR separately (it can differ from the company UTR for
> director/shareholder returns).

---

## 4. Phase 2 — End-of-year accounts (CT600) workflow

The CT600 draft is computed **from the period's profit & loss** (turnover, total costs, taxable
profit) and applies Corporation Tax rates (19% small profits ≤ £50k; 25% main rate > £250k; 25%
with marginal relief of 3/200 between). Everything is practice-staff only.

### Step 2.1 — Complete the year's bookkeeping

Make sure the financial year is fully posted in the client workspace before preparing the filing:

- **Sales** invoices (`/portal/sales`) — each posts Debtors ↔ Income + VAT control
- **Purchases** invoices (`/portal/purchases`) — Expense + input VAT ↔ Creditors
- **Expenses** (`/portal/expenses`) — Expense + input VAT ↔ Bank
- **Payments** against invoices (payments delete/reduce the debtor/creditor balances)

All reports read exclusively from the double-entry journals, so the P&L (and therefore the CT600)
is only as accurate as the posting. Sanity-check the year in **Reports → Profit & Loss** before
filing.

### Step 2.2 — Create the accounting period

1. Open the client workspace → **Filing Centre** (`/portal/filings`).
2. Switch to the **Accounting periods** tab.
3. In the **New period** card enter:
   - **Name** — e.g. `Year ended 2026`
   - **Starts on** — first day of the financial year (e.g. `2025-04-01`)
   - **Ends on** — last day of the financial year (e.g. `2026-03-31`)
4. Click **Create period**.

The period appears in the list with status **open**. Once bookkeeping is final you can use the
status buttons to move it to **closed** or **locked** (locked periods can still be filed; the
status is an internal control, the code does not block filing on it).

### Step 2.3 — Prepare the CT600 draft

1. Stay in the client workspace → **Filing Centre** → **Corporation Tax (CT600)** tab.
2. In the **Prepare year-end filing** card, click the period you just created
   (periods that already have a CT600 draft are hidden; if all periods have drafts you'll see
   "All periods already have a CT600 draft.").
3. The portal runs `profitAndLoss()` for the period dates and inserts a `ct600_filings` row with:
   - **Turnover** = total income
   - **Total costs** = COGS + expenses
   - **Taxable profit** = net profit from the P&L
   - **Corporation Tax** = `computeCorporationTax(profit)` (19% / 25% / marginal relief)
   - **Rate note** (e.g. "Small profits rate 19%.")

The new card shows status **Draft** with all four figures plus the rate note. **Review these
figures against the P&L before submitting.**

### Step 2.4 — File the CT600 with HMRC

1. On the draft card, click **File CT600 with HMRC** (practice staff only).
2. The server calls `submitCt600({ utr, periodEnd, ctDue })`:
   - sandbox mode → returns a realistic acknowledgement immediately;
   - live mode → requires the live gateway implementation (see Section 7).
3. The filing row is updated: status → **filed**, `submitted_by`, `submitted_at`, and the full
   `hmrc_receipt` JSON are stored; an audit entry `ct600.filed` (with the receipt ID) is written.
4. The card now shows a green **Filed with HMRC · <date>** badge and a green receipt box:
   `Receipt <receiptId> · processed <processingDate>`.

> A draft cannot be filed twice — `submitCt600Action` throws "Already filed" if you try.

### Step 2.5 — Verify from the practice side

- **Admin → Filing Centre** (`/admin/filings`) shows a **CT600 drafts** table (one row per draft
  with client, period, CT due and a **File CT600** button) — this is the batch-submission view
  used when filing many clients.
- The **Recently filed with HMRC** table lists the last 10 submitted filings (VAT / CT600 / SA)
  with type, client, period and submission date.

---

## 5. Phase 3 — Self Assessment (SA100) workflow

The SA draft is computed from income figures entered on the form using **2025-26 rates**:
personal allowance £12,570 (tapered above £100k), income tax bands 20% / 40% / 45%, dividend
allowance £500 (8.75% / 33.75% / 39.35%), and Class 4 NIC at 6% (£12,570–£50,270) then 2% above.

### Step 5.1 — Open the Self Assessment tab

Client workspace → **Filing Centre** → **Self Assessment** tab.

### Step 5.2 — Enter the taxpayer's details and income

In the **New Self Assessment** card fill in:

| Field | Notes |
|---|---|
| **Taxpayer name \*** | e.g. `James Director` (required) |
| **UTR** | the taxpayer's personal 10-digit UTR (used for `submitSelfAssessment`) |
| **Tax year** | defaults to the current UK tax year, e.g. `2026-27` — change for prior years |
| **Employment income** | salary / wages for the year |
| **Self-employed profit** | taxable trading profit (drives Class 4 NIC) |
| **Dividends** | dividend income (allowance £500) |
| **Interest** | bank/savings interest |
| **Other** | any other taxable income |

### Step 5.3 — Compute the return

Click **Compute return**. The server runs `computeSelfAssessment(...)` and inserts an `sa_filings`
row with the computed **personal allowance, income tax, Class 4 NIC and total due**. A draft card
appears showing:

- **Total income** (sum of all five income fields)
- **Income tax**
- **Class 4 NIC**
- **Total due** (the figure HMRC would collect)

Review these numbers against the taxpayer's records before submitting.

### Step 5.4 — File with HMRC

1. On the draft card, click **File with HMRC** (practice staff only).
2. The server calls `submitSelfAssessment({ utr, taxYear, totalDue })`:
   - sandbox → immediate acknowledgement;
   - live → requires the live gateway (Section 7).
3. Status becomes **filed**; `submitted_by`, `submitted_at` and the `hmrc_receipt` JSON are stored;
   audit entry `sa.filed` (with receipt ID) is written.
4. The card shows the green **Filed · <date>** badge and the receipt ID.

### Step 5.5 — Verify from the practice side

- **Admin → Filing Centre** shows a **Self Assessment drafts** table (taxpayer, client, year, tax
  due, **File SA** button) — useful for submitting all directors' returns at once.
- **Recently filed with HMRC** lists SA submissions with their tax year.

---

## 6. Phase 4 — (Optional) VAT returns, for completeness

The same Filing Centre also handles quarterly VAT:

1. Client workspace → **VAT** → for each open quarterly period click **Compute 9 boxes**
   (creates a `vat_returns` draft from the ledger, invoice-date accounting).
2. Review the 9 boxes, then **Submit to HMRC** (practice staff only) — or batch-submit from
   **Admin → Filing Centre → VAT returns ready to file**.

Not required for CT600/SA setup, but it shares the same `hmrc.ts` gateway and receipt storage.

---

## 7. Phase 5 — Going live with real HMRC submissions

The portal ships in **sandbox** mode by default (`LEAP_HMRC_MODE=sandbox`): `submitVatReturn`,
`submitCt600` and `submitSelfAssessment` return realistic fake acknowledgements so the entire
workflow is demonstrable. **No real returns are sent in sandbox mode.**

To file real returns, in order:

1. **Register as software on the [HMRC Developer Hub](https://developer.service.hmrc.gov.uk/)**
   and complete the production-readiness checklist for the APIs you use:
   - **MTD VAT** (VAT returns)
   - **Corporation Tax** API (CT600)
   - **Individual Tax** API (Self Assessment)
2. **Get client authorisations** — each client must complete an OAuth grant (or the practice
   holds a Software Vendor-style authorisation) linking their VRN / UTR to your application.
3. **Implement the live branches** in `src/lib/hmrc.ts` (the `MODE === "live"` paths currently
   throw). You need to POST to:
   - `/organisations/vat/{vrn}/returns` (MTD VAT)
   - `/corporation-tax/utr/{utr}/returns` (CT600)
   - `/individuals/self-assessment/utr/{utr}/returns/{taxYear}` (SA)
   including the **fraud-prevention headers** and the OAuth bearer token.
4. **CT600 specifics:** real CT600 submission requires HMRC-approved software status plus iXBRL
   computation (the portal currently files the *figures*; statutory accounts/iXBRL is a
   prerequisite for HMRC acceptance). SA submission is only available via HMRC-approved software
   vendors.
5. Set **`LEAP_HMRC_MODE=live`** in the environment and redeploy. Each filed row then stores the
   real HMRC receipt.

Until step 3 is done, keep `LEAP_HMRC_MODE=sandbox` — the portal is fully usable for demos,
training and internal process.

### Live rollout — checklist (CT600 & Self Assessment)

**HMRC side**
- [ ] Register on the [HMRC Developer Hub](https://developer.service.hmrc.gov.uk/) for the
      **Corporation Tax API** and the **Individual Tax API (Self Assessment)**
- [ ] Confirm your **HMRC-approved software status** — real CT600 submission requires approval,
      and SA submission is only available via approved vendors; the portal's live branches
      (`submitCt600`, `submitSelfAssessment`) expect this in place
- [ ] Complete the production checklist and note your software name, client ID/secret
- [ ] **Test against the HMRC sandbox** APIs first with the standard test identifiers
- [ ] Get **client authorisations** (OAuth grants per UTR, or a Software Vendor-style
      authorisation held by the practice): one grant per company UTR (CT600) and per individual
      UTR (SA)

**Data readiness (before any live filing)**
- [ ] Verify every client has its **10-digit Corporation Tax UTR** on the client record — the
      CT600 submission sends `utr` from `clients`; a missing value falls back to `"n/a"` (fails
      in live mode)
- [ ] Verify each SA draft has the **taxpayer's personal UTR** entered (it can differ from the
      company UTR for directors)
- [ ] Reconcile the CT600 draft figures (turnover, total costs, taxable profit) against the
      final P&L before submitting — the portal computes these from the ledger
- [ ] Review the SA computation scope: the portal's `computeSelfAssessment` covers employment,
      dividends, interest, self-employed profit and other income using 2025-26 rates; it does
      **not** model capital gains, student loans, pension contributions relief, or the full SA100
      dataset — decide whether that scope is sufficient before live use

**Code side**
- [ ] Implement the **live branches** in `src/lib/hmrc.ts` (currently throw): POST to
      `/corporation-tax/utr/{utr}/returns` (CT600) and
      `/individuals/self-assessment/utr/{utr}/returns/{taxYear}` (SA) with the OAuth bearer token
- [ ] Add the **fraud-prevention headers** (Vendor ID, Submitter ID, Device ID, Transaction ID,
      etc. — required for real submissions)
- [ ] **CT600/iXBRL:** produce the iXBRL-tagged accounts + CT600 that HMRC accepts — the portal
      currently files the *figures*; wire in an iXBRL compute step (or a compatible provider)
      before live CT submission
- [ ] Handle **error responses & retries** (validation errors, 5xx, token refresh) and map them
      to the filing `status` (`rejected` is already in the schema)
- [ ] Consider **agent/Software-Vendor flow** if the practice files on behalf of clients without
      individual OAuth grants

**Deployment & security**
- [ ] Set **`LEAP_HMRC_MODE=live`** in the environment and redeploy
- [ ] Change all seeded passwords and remove/archive demo data (Acme Trading Ltd)
- [ ] Add rate limiting & CSRF hardening if the portal is exposed widely (Server Actions are
      same-origin POST-only today)
- [ ] Turn on Neon **point-in-time restore** — `ct600_filings.hmrc_receipt`, `sa_filings.hmrc_receipt`
      and `audit_log` are your evidence trail for every submission
- [ ] Set up monitoring/alerting for filing failures — deadlines are statutory

**Post-go-live validation (first real cycle)**
- [ ] File **one** real CT600 and one real SA return and confirm the receipt ID matches HMRC records
- [ ] Reconcile the CT payment (9 months + 1 day after period end) and SA payment schedule
      (31 January / 31 July) with the portal's `total_due` figures
- [ ] Repeat `npx tsx scripts/e2e-filing.mjs` in live mode to confirm the pipeline passes end-to-end

> **Recommended sequencing:** stand up VAT live first (simplest — see
> [vat-filing-guide.md](vat-filing-guide.md)), then tackle CT600, and SA last. The VAT gateway
> (`submitVatReturn`) shares the same OAuth/fraud-prevention plumbing, so it de-risks the harder
> CT600/SA integration.

---

## 8. Verification & testing

Automated end-to-end coverage ships with the repo:

```bash
DATABASE_URL=postgres://... npm run db:push
npx tsx scripts/e2e-engine.mjs    # 29 assertions: ledger, VAT, CT, SA computations
npx tsx scripts/e2e-filing.mjs    # full VAT/CT600/SA filing pipeline against seeded data
```

Manual smoke test (recommended after setup):

1. Log in as **account manager** → open the seeded client's workspace → **Filing Centre**.
2. Create an accounting period → prepare CT600 draft → **File CT600 with HMRC**.
3. Confirm the green **Filed with HMRC** badge + receipt ID appear, and the same filing shows
   under **Admin → Filing Centre → Recently filed with HMRC**.
4. Create an SA draft (e.g. employment £50,000, dividends £2,000) → confirm income tax / NIC /
   total due are computed → **File with HMRC** → check the receipt.
5. Check the `audit_log` table for `ct600.drafted`, `ct600.filed`, `sa.drafted`, `sa.filed`.

---

## 9. Troubleshooting & operational tips

| Symptom | Cause / fix |
|---|---|
| "No periods yet" on CT600 tab | Create an accounting period first (Filing Centre → Accounting periods). |
| "Create an accounting period first." | CT600 drafts are built from a period; there is no free-form CT600. |
| "All periods already have a CT600 draft." | One draft per period — create a new period or file the existing draft. |
| Filing button not visible | You're logged in as a client user (drafts only) — practice staff must file. |
| Account manager can't see a client | Not mapped in `client_account_managers` — assign them in Admin → Clients. |
| "Already filed" error | The filing was already submitted; check the receipt on the card. |
| Missing UTR on the filing | Client record has no UTR, or SA form left UTR blank — the gateway was called with `n/a` (sandbox) and live submission would fail. |
| Badge shows "HMRC gateway: sandbox" | `LEAP_HMRC_MODE` env var is unset or `sandbox` — expected until Section 7 is completed. |

Deadlines to plan around (standard HMRC rules):

- **CT600**: file within **12 months** of the accounting period end; pay CT within **9 months + 1 day**.
- **Self Assessment**: online filing by **31 January** following the end of the tax year (e.g.
  for 2026-27, by 31 January 2028); payments on account fall due 31 January and 31 July.

Operational hygiene before real use:

- Change all seeded passwords and remove demo data.
- Back up Neon (point-in-time restore) — the `audit_log` and `hmrc_receipt` columns are your
  evidence trail for every submission.
- Add rate limiting / CSRF hardening if the portal is exposed widely (Server Actions are
  same-origin POST-only today).
- Review HMRC fraud-prevention header requirements before live filing.

---

## Appendix — Where the data lives

| Table | Purpose |
|---|---|
| `clients` | `utr`, `vat_number`, `company_number`, ARD month — read by the filing actions |
| `accounting_periods` | Period definitions (`starts_on`, `ends_on`, status open/closed/locked) |
| `ct600_filings` | One row per year-end filing: turnover, costs, profit, CT due, status, receipt |
| `sa_filings` | One row per SA return: taxpayer, UTR, tax year, income fields, computed tax, status, receipt |
| `vat_returns` | 9-box VAT returns (status draft/approved/filed/rejected) |
| `audit_log` | `vat_return.drafted/filed`, `ct600.drafted/filed`, `sa.drafted/filed` with receipt IDs |
| `users` / `client_account_managers` | Role + client mapping that enforce who may file for whom |

### Key source files

- `src/actions/filings.ts` — server actions: draft + submit for VAT / CT600 / SA
- `src/lib/filings.ts` — `computeCorporationTax()` (19%/25%/marginal relief), `computeSelfAssessment()` (2025-26 rates), `currentTaxYear()`
- `src/lib/hmrc.ts` — gateway abstraction: `submitVatReturn`, `submitCt600`, `submitSelfAssessment`; sandbox vs live
- `src/app/portal/filings/page.tsx` — client-workspace Filing Centre (periods / CT600 / SA tabs)
- `src/app/admin/filings/page.tsx` — practice batch-submission centre + recently filed
- `src/lib/access.ts` — `requirePractice` / `requireClientScope` guards
