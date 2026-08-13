# VAT filing via the Leap Portal — step-by-step setup & first submission

The VAT flow is the quickest to get going, exactly as you suspected: it needs **no accounting
periods, no UTR, no iXBRL** — just a client with a VAT number, a quarter of posted invoices and
expenses, and two clicks (**Compute 9 boxes** → **Submit to HMRC**). The portal computes the
9-box return from your ledger using invoice-date accounting and files it through the HMRC gateway.

Everything below matches the actual implementation (`src/lib/vat.ts`, `src/actions/filings.ts`,
`src/lib/hmrc.ts`, `src/app/portal/vat/page.tsx`, `src/app/admin/filings/page.tsx`). In the
default **`LEAP_HMRC_MODE=sandbox`** mode, "Submit to HMRC" returns a realistic HMRC
acknowledgement (receipt ID, form bundle number, processing date) that is stored against the
return — nothing is actually sent to HMRC. Section 9 explains the few steps to go live.

---

## The 10-minute path (TL;DR)

1. `npm install && cp .env.example .env && npm run db:push && npm run db:seed && npm run dev`
2. Log in as **Leap Admin** → confirm the client has a **VAT number** (seed client Acme Trading
   Ltd already has `GB 987 6543 21`, stagger = March).
3. Open the client workspace → **VAT** → **Prepare a return** → **Compute 9 boxes**.
4. Check the figures → **Submit to HMRC** → green **Filed** badge + receipt ID.
5. See it in **Admin → Filing Centre → Recently filed with HMRC**.

---

## 1. Who can do what (VAT)

| Task | Leap Admin | Account Manager | Client user |
|---|---|---|---|
| Register client's VAT profile | ✅ | ❌ | ❌ |
| Post sales / purchase invoices & expenses | ✅ | ✅ (assigned) | ✅ own company |
| **Compute 9 boxes** (create draft return) | ✅ | ✅ (assigned) | ❌ |
| **Submit to HMRC** | ✅ any client | ✅ assigned only | ❌ |
| View returns & receipts | ✅ | ✅ assigned only | ✅ own company |

Key points:

- Clients can see their returns and the filed receipt, but **only practice staff see the
  "Compute 9 boxes" and "Submit to HMRC" buttons** (the page renders them only for
  `scope.practice`).
- Account managers are limited to clients mapped in `client_account_managers` — the server
  enforces this in `requireClientScope()` on every draft/submit action.

---

## 2. Phase 0 — Install & run (one-time, ~5 minutes)

```bash
npm install
cp .env.example .env          # set DATABASE_URL to a Postgres connection string
npm run db:push               # creates all tables (idempotent — safe to re-run)
npm run db:seed               # demo practice + "Acme Trading Ltd" client with posted data
npm run dev                   # http://localhost:3000
```

Any Postgres 14+ works locally. On Vercel + Neon, set `DATABASE_URL` (pooled string) and
`LEAP_HMRC_MODE=sandbox` as environment variables, apply `db/schema.sql`, and redeploy.

Demo logins after seeding (change before going live):

| Who | Email | Password |
|---|---|---|
| Leap Admin | `admin@leap.co.uk` | `LeapAdmin123!` |
| Account Manager | `sarah@leap.co.uk` | `LeapManager123!` |
| Client user | `james@acmetrading.co.uk` | `AcmeClient123!` |

---

## 3. Phase 1 — Register the client for VAT (admin, once per client)

The VAT page can only generate periods for a client that has a **VAT profile**
(a row in `vat_settings`). Without it the page shows *"Not VAT registered. Your Leap account
manager can register the business and switch this on."*

**When creating a client** (Admin → Clients → New client):

1. Fill in **VAT number** (e.g. `GB 123 4567 89`).
2. Optionally set **VAT registered on** and **VAT stagger month** — the month in which the
   client's first VAT quarter ends (e.g. **3 = March** → quarters end Mar/Jun/Sep/Dec; this is
   the default).
3. Save. The server automatically inserts the `vat_settings` row
   (`src/actions/admin.ts` → `createClientAction`).

**For an existing client** (Admin → Clients → [client] → Edit): set/update **VAT number** and
**VAT stagger month** and save — `updateClientAction` upserts `vat_settings` for you.

**Verify:** open the client workspace → **VAT** → the **VAT profile** card shows VAT number,
registered date, scheme (standard), frequency (quarterly) and stagger month. The seed client is
already set up: **Acme Trading Ltd**, `GB 987 6543 21`, registered 2018-01-01, stagger = March.

> The submitted return uses the **VAT number from the `clients` record** (`submitVatReturnAction`
> reads `vat_number` from `clients`), so keep both the client record and the VAT profile in sync.

---

## 4. Phase 2 — Book the quarter (the only manual input)

VAT returns are built from **posted documents with an issue/spend date inside the quarter**,
on invoice-date accounting (standard tax point — the date the invoice is issued / expense
incurred, not when it's paid).

What counts:

| Document | Where | Contributes to |
|---|---|---|
| **Sales invoice** (kind = sale, status `posted`/`partial`/`paid`) | Portal → Sales | Box 1 (output VAT), Box 6 (net sales) |
| **Purchase invoice** (kind = purchase, status `posted`/`partial`/`paid`) | Portal → Purchases | Box 4 (input VAT), Box 7 (net purchases) |
| **Expense with "VAT reclaimable" ticked** | Portal → Expenses | Box 4 (input VAT), Box 7 (net expenses) |

Practical checklist before computing a return:

1. Post every sales invoice issued in the quarter (with correct VAT rate per line).
2. Post every purchase bill and expense for the quarter; make sure expenses are marked
   **VAT reclaimable** (otherwise they're excluded from input VAT).
3. Payments are **not** needed for the return — the boxes are computed from invoice dates
   (`i.issue_date BETWEEN $start AND $end`), not payment dates.
4. Double-check the quarter's totals in **Reports → Profit & Loss** / **Reports → VAT**-related
   views if available, so the return agrees with the books.

---

## 5. Phase 3 — Compute the return ("Compute 9 boxes")

1. Open the client workspace → **VAT** (`/portal/vat`) as practice staff.
2. In the **Prepare a return** card you'll see the **open quarterly periods** generated from the
   VAT profile's stagger month (20 quarters back, filtered to periods after `registered_on`), each
   with its **filing deadline** — period end + 1 calendar month, day 7 (e.g. quarter ending
   30 June → due 7 August). Overdue periods show a red badge.
3. Click **Compute 9 boxes** for the period you want.
   - The server runs `computeVatBoxes()` over the ledger and inserts a `vat_returns` row with all
     nine boxes and `due_by`, status **draft**.
   - It's **idempotent**: clicking again for the same period won't duplicate the return
     (`createVatReturnDraftAction` checks for an existing row first).
4. The return appears in the **VAT returns** table as *Draft — awaiting Leap*, with **VAT due**
   (Box 3), **Reclaimed** (Box 4) and **Net** (Box 3 − Box 4).

How the nine boxes are computed (`computeVatBoxes`):

| Box | Meaning | Source |
|---|---|---|
| 1 | VAT due on sales (output VAT) | Σ sales invoice VAT in period |
| 2 | VAT due on EU acquisitions | always 0 in this build |
| 3 | Total VAT due (1 + 2) | Box 1 + Box 2 |
| 4 | VAT reclaimed on purchases & expenses (input VAT) | Σ purchase VAT + reclaimable expense VAT |
| 5 | Net VAT to pay (or reclaim) | **|Box 3 − Box 4|** |
| 6 | Total value of sales excl. VAT | Σ sales invoice net in period |
| 7 | Total value of purchases & expenses excl. VAT | Σ purchase net + expense net |
| 8 | EU sales | always 0 in this build |
| 9 | EU acquisitions | always 0 in this build |

> Boxes 2/8/9 are hard-coded to zero — fine for GB-only trade. If you have clients with EU
> supplies, `computeVatBoxes` in `src/lib/vat.ts` is the place to extend it.

---

## 6. Phase 4 — Review before filing

For each draft return check:

- **Net** (Box 5) is the number HMRC expects to see in the VAT account for that quarter.
- **VAT due** vs **Reclaimed** split looks right (e.g. a net-payment quarter vs a reclaim quarter).
- **Box 6 / Box 7** (ex-VAT totals) roughly match the P&L turnover and cost lines for the period.
- Spot-check one or two large invoices in **Sales** / **Purchases** to confirm VAT rates were
  entered correctly — the boxes are only as good as the posting.

There is no separate "approve" step before filing; if you want a second pair of eyes, an account
manager reviews the draft in the workspace, then the admin (or the assigned manager) submits it.

---

## 7. Phase 5 — Submit to HMRC

1. On the draft row click **Submit to HMRC** (practice staff only — the button is not rendered
   for client users).
   - The server calls `submitVatReturn({ clientVatNumber, boxes, periodEnd })` → in sandbox mode
     an acknowledgement is returned immediately (endpoint
     `/organisations/vat/{vrn}/returns`); in live mode it POSTs via the live gateway (Section 9).
   - The row is updated: status → **filed**, `submitted_by`, `submitted_at`, and the full
     `hmrc_receipt` JSON (receipt ID, form bundle number, processing date) are stored; an audit
     entry `vat_return.filed` (with the receipt ID) is written.
2. The row now shows the green **Filed · <date>** badge. Clicking submit again throws
   **"Already filed"**.
3. **Batch view:** Admin → **Filing Centre** shows a **VAT returns ready to file** table across
   all (assigned) clients — client, period, **due-by** badge (red when overdue), **Net VAT** and a
   **Submit to HMRC** button. This is the place to file several clients' quarters in one go.
4. **Recently filed with HMRC** (same page) lists the last 10 submissions with type, client,
   period and date — your at-a-glance filing log. Full history lives in the `vat_returns` table
   and the `audit_log`.

---

## 8. Phase 6 — Verify & test

Automated coverage ships with the repo:

```bash
DATABASE_URL=postgres://... npm run db:push
npx tsx scripts/e2e-filing.mjs    # VAT + CT600 + SA filing pipeline against seeded data
npx tsx scripts/e2e-engine.mjs    # 29 assertions incl. VAT computations
```

Manual smoke test after setup:

1. Login as `sarah@leap.co.uk` (account manager) → open **Acme Trading Ltd** workspace → **VAT**.
2. **Compute 9 boxes** for the nearest open quarter → confirm non-zero boxes (seed data has
   posted invoices & expenses).
3. **Submit to HMRC** → green **Filed** badge + receipt ID.
4. Admin → **Filing Centre** → the submission appears under **Recently filed with HMRC**.
5. Check the `audit_log` table for `vat_return.drafted` and `vat_return.filed` rows.

### Worked example (seeded Acme Trading Ltd data)

Seed dates are relative to the day you run it, so documents may straddle two quarters, but if the
following all fall inside one quarter the boxes are:

| Document | Net | VAT |
|---|---|---|
| Sale INV-0001 (wholesale @20%) | 8,400.00 | 1,680.00 |
| Sale INV-0002 (consulting @20%) | 1,140.00 | 228.00 |
| Sale INV-0003 (wholesale @20%) | 6,200.00 | 1,240.00 |
| Purchase BILL-0001 (hosting @20%) | 720.00 | 144.00 |
| Purchase BILL-0002 (stationery @20%) | 340.00 | 68.00 |
| Expense — train (0%) | 86.00 | 0.00 |
| Expense — Xero sub (@20%) | 45.00 | 9.00 |
| Expense — Google Ads (@20%) | 420.00 | 84.00 |
| Expense — team lunch (@20%) | 96.40 | 19.28 |

→ **Box 1 = £3,148.00** · **Box 3 = £3,148.00** · **Box 4 = £324.28** · **Box 5 = £2,823.72**
· **Box 6 = £15,740.00** · **Box 7 = £1,707.40** (Boxes 2/8/9 = 0).

---

## 9. Going live with real HMRC submissions

Sandbox mode (`LEAP_HMRC_MODE=sandbox`, the default) returns fake acknowledgements — **no real
return is sent**. To file real VAT returns:

1. **Register as software on the [HMRC Developer Hub](https://developer.service.hmrc.gov.uk/)**
   for **MTD VAT** and complete the production checklist (you'll get a software name + client ID).
2. **Get each client's authorisation**: the client (or you, as their agent) grants OAuth access
   linking their **VRN** to your application. MTD VAT is mandatory for all VAT-registered
   businesses (registration threshold currently £90,000 — verify current rules on HMRC's site).
3. **Implement the live branch** of `submitVatReturn` in `src/lib/hmrc.ts` (the `MODE === "live"`
   path currently throws). It must POST to `/organisations/vat/{vrn}/returns` with the OAuth
   bearer token and the **fraud-prevention headers**.
4. Set **`LEAP_HMRC_MODE=live`** and redeploy. Each filed row then stores the real HMRC receipt.

Until then, keep sandbox mode — the whole workflow is identical, just simulated.

### VAT live rollout — checklist

**HMRC side**
- [ ] Create an account on the [HMRC Developer Hub](https://developer.service.hmrc.gov.uk/)
- [ ] Register your software for **MTD VAT** and note your software name, client ID/secret
- [ ] Complete the **production checklist** (contact details, software statement, VAT number of a
      real client you'll test with)
- [ ] Get **OAuth grants** from each client (or act as their agent): authorisation links their
      VRN to your application — one grant per client VRN
- [ ] Test against the **MTD VAT sandbox API** first: sandbox VRN `999 999 001` is the standard
      test number HMRC provides for sandbox submissions

**Code side**
- [ ] Implement the **live branch** of `submitVatReturn` in `src/lib/hmrc.ts` (currently throws):
      POST to `/organisations/vat/{vrn}/returns` with the OAuth bearer token
- [ ] Add the **fraud-prevention headers** (HMRC's Vendor & Submitter ID, Device ID, Transaction
      ID etc. — required for real submissions; the sandbox receipt already records
      `fraudPreventionHeaders: true` as a placeholder)
- [ ] Handle **error responses & retries** (validation errors, 5xx, token refresh) and map them to
      the `vat_returns.status` field (`approved` / `rejected` are already in the schema)
- [ ] Consider extending `computeVatBoxes` for Boxes 2/8/9 if any client has EU acquisitions/sales
      (currently hard-coded to 0)

**Deployment & security**
- [ ] Set **`LEAP_HMRC_MODE=live`** in the Vercel environment and redeploy
- [ ] Change all seeded passwords and remove/archive demo data (Acme Trading Ltd)
- [ ] Add rate limiting & CSRF hardening if the portal is exposed widely (Server Actions are
      same-origin POST-only today)
- [ ] Turn on Neon **point-in-time restore** — `vat_returns.hmrc_receipt` and `audit_log` are your
      evidence trail for every submission
- [ ] Set up monitoring/alerting for filing failures (a failed live submission is time-sensitive)

**Post-go-live validation (first real quarter)**
- [ ] File **one** client's real return and confirm the receipt ID matches in the HMRC VAT account
- [ ] Reconcile Box 5 (net VAT) against the client's HMRC statement
- [ ] Repeat the e2e filing test (`npx tsx scripts/e2e-filing.mjs`) in live mode to confirm the
      pipeline still passes end-to-end

> CT600/SA live filing is a separate, longer track — it requires HMRC-approved software status and
> iXBRL computation, and SA submission is only available via approved vendors. VAT is the right
> first live integration.

---

## 10. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| "Not VAT registered…" on the VAT page | No `vat_settings` row — set the VAT number (and stagger) in Admin → Clients → edit. |
| No periods in "Prepare a return" | Stagger month/`registered_on` missing, or all periods already have returns. |
| "Compute 9 boxes" button not visible | You're logged in as a client user — practice staff (admin/account manager) see it. |
| Boxes all zero | No posted sales/purchases/reclaimable expenses dated inside the period — check invoice status is `posted`/`partial`/`paid` and `issue_date` falls in the quarter. |
| Input VAT (Box 4) looks low | Expenses without the **VAT reclaimable** tick are excluded; purchases outside the quarter don't count. |
| "Submit to HMRC" not visible | Client users can't file — an admin or the mapped account manager must submit. |
| "Already filed" error | That return was already submitted; check the receipt on the row. |
| Wrong due-by date | `due_by` = period end + 1 month, day 7 (HMRC: file & pay by the 7th of the month after the quarter end). |
| Account manager can't see a client's VAT | Not mapped in `client_account_managers` — assign in Admin → Clients. |

---

## Appendix — Key files & tables

| File / table | Role |
|---|---|
| `src/app/portal/vat/page.tsx` | Client VAT page: profile card, returns table, "Prepare a return" |
| `src/lib/vat.ts` | `vatPeriods()` (stagger-aware quarters + due dates), `computeVatBoxes()` (9 boxes) |
| `src/actions/filings.ts` | `createVatReturnDraftAction`, `submitVatReturnAction` |
| `src/lib/hmrc.ts` | `submitVatReturn()` — sandbox vs live gateway |
| `src/app/admin/filings/page.tsx` | Batch "VAT returns ready to file" + "Recently filed" |
| `vat_settings` | Per-client VAT profile: VRN, `registered_on`, scheme, frequency, `stagger_month` |
| `vat_returns` | One row per return: 9 boxes, `due_by`, status, `submitted_by/at`, `hmrc_receipt` |
| `audit_log` | `vat_return.drafted` / `vat_return.filed` entries with receipt IDs |
