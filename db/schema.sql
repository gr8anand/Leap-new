-- ============================================================================
-- Leap Practice Portal — Neon (PostgreSQL) schema
-- Run this file in full against your Neon database:
--   npm run db:push          (uses DATABASE_URL from .env)
--   or paste into the Neon SQL editor and run.
-- Idempotent: safe to re-run.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- Practice (the accounting firm running the portal, e.g. Leap)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS practice (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Clients (companies the practice looks after)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS clients (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                      text NOT NULL,
  company_number            text,
  utr                       text,                       -- Corporation Tax UTR
  vat_number                text,
  email                     text,
  phone                     text,
  address_line_1            text,
  address_line_2            text,
  city                      text,
  postcode                  text,
  country                   text NOT NULL DEFAULT 'GB',
  incorporation_date        date,
  sic_code                  text,
  industry                  text,
  status                    text NOT NULL DEFAULT 'active'
                            CHECK (status IN ('active','onboarding','archived')),
  accounting_reference_month int NOT NULL DEFAULT 3 CHECK (accounting_reference_month BETWEEN 1 AND 12),
  created_by                uuid,                       -- users.id (added after users exists)
  created_at                timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Users — practice team (leap_admin / account_manager) and client users
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email          text NOT NULL,
  password_hash  text NOT NULL,
  full_name      text NOT NULL,
  role           text NOT NULL CHECK (role IN ('leap_admin','account_manager','client_user')),
  client_id      uuid REFERENCES clients(id) ON DELETE CASCADE,   -- null for practice staff
  phone          text,
  job_title      text,
  is_active      boolean NOT NULL DEFAULT true,
  last_login_at  timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS users_email_uniq ON users (lower(email));
CREATE INDEX IF NOT EXISTS users_client_idx ON users (client_id);

ALTER TABLE clients DROP CONSTRAINT IF EXISTS clients_created_by_fkey;
ALTER TABLE clients ADD CONSTRAINT clients_created_by_fkey
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL;

-- ---------------------------------------------------------------------------
-- Sessions (cookie-based auth, server side)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sessions (
  token        text PRIMARY KEY,
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at   timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);

-- ---------------------------------------------------------------------------
-- Module entitlements per client (accounting / crm / outsourcing / payroll)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS client_modules (
  client_id   uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  module      text NOT NULL CHECK (module IN ('accounting','crm','outsourcing','payroll')),
  enabled     boolean NOT NULL DEFAULT true,
  enabled_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  enabled_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (client_id, module)
);

-- ---------------------------------------------------------------------------
-- Client <-> AccountManager mapping (practice staff assigned to a client)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS client_account_managers (
  client_id   uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  is_primary  boolean NOT NULL DEFAULT false,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (client_id, user_id)
);

-- ---------------------------------------------------------------------------
-- Accounting periods (financial years)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS accounting_periods (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id   uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  name        text NOT NULL,
  starts_on   date NOT NULL,
  ends_on     date NOT NULL,
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed','locked')),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS accounting_periods_client_idx ON accounting_periods (client_id);

-- ---------------------------------------------------------------------------
-- Chart of accounts (per client)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS accounts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id   uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  code        text NOT NULL,
  name        text NOT NULL,
  type        text NOT NULL CHECK (type IN ('asset','liability','equity','income','expense')),
  description text,
  is_system   boolean NOT NULL DEFAULT false,
  archived    boolean NOT NULL DEFAULT false,
  UNIQUE (client_id, code)
);

-- ---------------------------------------------------------------------------
-- Contacts (customers / vendors) — accounting view
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS contacts (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id      uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  kind           text NOT NULL DEFAULT 'customer' CHECK (kind IN ('customer','vendor','both')),
  name           text NOT NULL,
  email          text,
  phone          text,
  company_number text,
  address_line_1 text,
  city           text,
  postcode       text,
  vat_number     text,
  default_account_id uuid REFERENCES accounts(id) ON DELETE SET NULL,  -- for purchase lines
  notes          text,
  is_active      boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS contacts_client_idx ON contacts (client_id);

-- ---------------------------------------------------------------------------
-- Bank accounts & transactions
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bank_accounts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id        uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  name             text NOT NULL,
  sort_code        text,
  account_number_4 text,          -- last 4 digits only
  currency         text NOT NULL DEFAULT 'GBP',
  opening_balance  numeric(14,2) NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS bank_transactions (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id          uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  bank_account_id    uuid NOT NULL REFERENCES bank_accounts(id) ON DELETE CASCADE,
  txn_date           date NOT NULL,
  description        text NOT NULL,
  amount             numeric(14,2) NOT NULL,   -- signed: + money in, - money out
  matched_payment_id uuid,
  matched_expense_id uuid,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bank_tx_client_date_idx ON bank_transactions (client_id, txn_date DESC);

-- ---------------------------------------------------------------------------
-- Invoices: sales invoices & purchase invoices (bills)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS invoices (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id   uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('sale','purchase')),
  number      text NOT NULL,
  contact_id  uuid REFERENCES contacts(id) ON DELETE SET NULL,
  issue_date  date NOT NULL,
  due_date    date NOT NULL,
  currency    text NOT NULL DEFAULT 'GBP',
  status      text NOT NULL DEFAULT 'draft'
              CHECK (status IN ('draft','posted','partial','paid','void')),
  subtotal    numeric(14,2) NOT NULL DEFAULT 0,
  vat_amount  numeric(14,2) NOT NULL DEFAULT 0,
  total       numeric(14,2) NOT NULL DEFAULT 0,
  notes       text,
  posted_at   timestamptz,
  created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS invoices_client_kind_idx ON invoices (client_id, kind, issue_date DESC);
CREATE INDEX IF NOT EXISTS invoices_status_idx ON invoices (client_id, status);

CREATE TABLE IF NOT EXISTS invoice_lines (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id   uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  description  text NOT NULL,
  account_id   uuid NOT NULL REFERENCES accounts(id),
  qty          numeric(12,2) NOT NULL DEFAULT 1,
  unit_price   numeric(12,2) NOT NULL DEFAULT 0,
  vat_rate     numeric(5,2) NOT NULL DEFAULT 20,   -- % : 0, 5, 20 ...
  net_amount   numeric(14,2) NOT NULL DEFAULT 0,
  vat_amount   numeric(14,2) NOT NULL DEFAULT 0,
  gross_amount numeric(14,2) NOT NULL DEFAULT 0,
  sort_order   int NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS invoice_lines_invoice_idx ON invoice_lines (invoice_id);

-- ---------------------------------------------------------------------------
-- Payments against invoices
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id       uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  invoice_id      uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  amount          numeric(14,2) NOT NULL,
  paid_on         date NOT NULL,
  method          text NOT NULL DEFAULT 'bank_transfer',
  reference       text,
  bank_account_id uuid REFERENCES bank_accounts(id) ON DELETE SET NULL,
  created_by      uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payments_invoice_idx ON payments (invoice_id);

-- ---------------------------------------------------------------------------
-- Expenses
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS expenses (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id      uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  contact_id     uuid REFERENCES contacts(id) ON DELETE SET NULL,    -- vendor, optional
  account_id     uuid NOT NULL REFERENCES accounts(id),
  description    text NOT NULL,
  spent_on       date NOT NULL,
  net_amount     numeric(14,2) NOT NULL DEFAULT 0,
  vat_amount     numeric(14,2) NOT NULL DEFAULT 0,
  gross_amount   numeric(14,2) NOT NULL DEFAULT 0,
  vat_reclaimable boolean NOT NULL DEFAULT true,
  status         text NOT NULL DEFAULT 'posted' CHECK (status IN ('draft','posted','void')),
  notes          text,
  created_by     uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS expenses_client_idx ON expenses (client_id, spent_on DESC);

-- ---------------------------------------------------------------------------
-- Double-entry journal (posted by the engine — never edited directly)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS journal_entries (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id   uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  entry_date  date NOT NULL,
  ref         text NOT NULL,
  source      text NOT NULL,          -- sale_invoice | purchase_invoice | payment | expense | vat | adjustment
  source_id   uuid,
  memo        text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS journal_entries_client_idx ON journal_entries (client_id, entry_date DESC);
CREATE INDEX IF NOT EXISTS journal_entries_source_idx ON journal_entries (source, source_id);

CREATE TABLE IF NOT EXISTS journal_lines (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id   uuid NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES accounts(id),
  debit      numeric(14,2) NOT NULL DEFAULT 0,
  credit     numeric(14,2) NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS journal_lines_entry_idx ON journal_lines (entry_id);
CREATE INDEX IF NOT EXISTS journal_lines_account_idx ON journal_lines (account_id);

-- ---------------------------------------------------------------------------
-- VAT
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS vat_settings (
  client_id           uuid PRIMARY KEY REFERENCES clients(id) ON DELETE CASCADE,
  vat_number          text,
  registered_on       date,
  scheme              text NOT NULL DEFAULT 'standard'
                      CHECK (scheme IN ('standard','flat_rate','cash')),
  flat_rate_pct       numeric(5,2) NOT NULL DEFAULT 0,
  filing_frequency    text NOT NULL DEFAULT 'quarterly' CHECK (filing_frequency IN ('quarterly','monthly','annual')),
  stagger_month       int NOT NULL DEFAULT 1 CHECK (stagger_month BETWEEN 1 AND 12), -- first period-end month
  created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS vat_returns (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id     uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  period_start  date NOT NULL,
  period_end    date NOT NULL,
  box1          numeric(14,2) NOT NULL DEFAULT 0,
  box2          numeric(14,2) NOT NULL DEFAULT 0,
  box3          numeric(14,2) NOT NULL DEFAULT 0,
  box4          numeric(14,2) NOT NULL DEFAULT 0,
  box5          numeric(14,2) NOT NULL DEFAULT 0,
  box6          numeric(14,2) NOT NULL DEFAULT 0,
  box7          numeric(14,2) NOT NULL DEFAULT 0,
  box8          numeric(14,2) NOT NULL DEFAULT 0,
  box9          numeric(14,2) NOT NULL DEFAULT 0,
  due_by        date,
  status        text NOT NULL DEFAULT 'draft'
                CHECK (status IN ('draft','approved','filed','rejected')),
  submitted_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  submitted_at  timestamptz,
  hmrc_receipt  jsonb,
  created_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS vat_returns_client_idx ON vat_returns (client_id, period_end DESC);

-- ---------------------------------------------------------------------------
-- Filings: Corporation Tax (CT600) and Self Assessment (SA100)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ct600_filings (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id      uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  period_id      uuid REFERENCES accounting_periods(id) ON DELETE SET NULL,
  company_utr    text,
  turnover       numeric(14,2) NOT NULL DEFAULT 0,
  total_costs    numeric(14,2) NOT NULL DEFAULT 0,
  taxable_profit numeric(14,2) NOT NULL DEFAULT 0,
  ct_rate_note   text,
  ct_due         numeric(14,2) NOT NULL DEFAULT 0,
  status         text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','filed','rejected')),
  submitted_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  submitted_at   timestamptz,
  hmrc_receipt   jsonb,
  created_by     uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ct600_client_idx ON ct600_filings (client_id);

CREATE TABLE IF NOT EXISTS sa_filings (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id             uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  tax_year              text NOT NULL,                -- e.g. '2025-26'
  taxpayer_name         text NOT NULL,
  utr                   text,
  employment_income     numeric(14,2) NOT NULL DEFAULT 0,
  dividends             numeric(14,2) NOT NULL DEFAULT 0,
  interest              numeric(14,2) NOT NULL DEFAULT 0,
  self_employed_profit  numeric(14,2) NOT NULL DEFAULT 0,
  other_income          numeric(14,2) NOT NULL DEFAULT 0,
  personal_allowance    numeric(14,2) NOT NULL DEFAULT 12570,
  income_tax            numeric(14,2) NOT NULL DEFAULT 0,
  class4_nic            numeric(14,2) NOT NULL DEFAULT 0,
  total_due             numeric(14,2) NOT NULL DEFAULT 0,
  status                text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','filed','rejected')),
  submitted_by          uuid REFERENCES users(id) ON DELETE SET NULL,
  submitted_at          timestamptz,
  hmrc_receipt          jsonb,
  created_by            uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sa_client_idx ON sa_filings (client_id);

-- ---------------------------------------------------------------------------
-- CRM module
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS crm_companies (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id                uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  name                     text NOT NULL,
  company_number           text,
  website                  text,
  industry                 text,
  stage                    text NOT NULL DEFAULT 'lead'
                           CHECK (stage IN ('lead','active','dormant','exited')),
  vat_registered           boolean NOT NULL DEFAULT false,
  accounting_reference_month int,                       -- client's own customer ARD month
  next_accounts_due        date,
  address_line_1           text,
  city                     text,
  postcode                 text,
  notes                    text,
  created_at               timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_companies_client_idx ON crm_companies (client_id);

CREATE TABLE IF NOT EXISTS crm_officers (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id   uuid NOT NULL REFERENCES crm_companies(id) ON DELETE CASCADE,
  full_name    text NOT NULL,
  role         text NOT NULL DEFAULT 'director' CHECK (role IN ('director','secretary','other')),
  appointed_on date,
  resigned_on  date,
  nationality  text,
  occupation   text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_officers_company_idx ON crm_officers (company_id);

CREATE TABLE IF NOT EXISTS crm_company_periods (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES crm_companies(id) ON DELETE CASCADE,
  label       text NOT NULL,
  starts_on   date NOT NULL,
  ends_on     date NOT NULL,
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open','filed','closed')),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_company_periods_idx ON crm_company_periods (company_id);

CREATE TABLE IF NOT EXISTS crm_contacts (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id          uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  company_id         uuid REFERENCES crm_companies(id) ON DELETE SET NULL,
  first_name         text NOT NULL,
  last_name          text NOT NULL DEFAULT '',
  job_title          text,
  email              text,
  phone              text,
  linked_contact_id  uuid REFERENCES contacts(id) ON DELETE SET NULL,  -- link into accounting contacts
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_contacts_client_idx ON crm_contacts (client_id);

CREATE TABLE IF NOT EXISTS crm_deals (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id         uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  company_id        uuid REFERENCES crm_companies(id) ON DELETE SET NULL,
  crm_contact_id    uuid REFERENCES crm_contacts(id) ON DELETE SET NULL,
  title             text NOT NULL,
  stage             text NOT NULL DEFAULT 'lead'
                    CHECK (stage IN ('lead','qualified','proposal','negotiation','won','lost')),
  value             numeric(14,2) NOT NULL DEFAULT 0,
  expected_close_on date,
  owner_id          uuid REFERENCES users(id) ON DELETE SET NULL,
  notes             text,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_deals_client_idx ON crm_deals (client_id, stage);

CREATE TABLE IF NOT EXISTS crm_activities (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id      uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  company_id     uuid REFERENCES crm_companies(id) ON DELETE SET NULL,
  crm_contact_id uuid REFERENCES crm_contacts(id) ON DELETE SET NULL,
  deal_id        uuid REFERENCES crm_deals(id) ON DELETE SET NULL,
  kind           text NOT NULL DEFAULT 'note' CHECK (kind IN ('note','call','email','meeting','task')),
  subject        text NOT NULL,
  body           text,
  due_on         date,
  completed      boolean NOT NULL DEFAULT false,
  created_by     uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_activities_client_idx ON crm_activities (client_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Outsourcing-ready tasks (assignable to practice staff or partner teams)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS partner_teams (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id      uuid REFERENCES clients(id) ON DELETE CASCADE,   -- null = practice-wide partner
  name           text NOT NULL,
  partner_org    text NOT NULL,
  email          text,
  speciality     text,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tasks (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id        uuid NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  title            text NOT NULL,
  description      text,
  priority         text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high','urgent')),
  status           text NOT NULL DEFAULT 'open'
                   CHECK (status IN ('open','in_progress','review','done','cancelled')),
  due_on           date,
  created_by       uuid REFERENCES users(id) ON DELETE SET NULL,
  assignee_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  partner_team_id  uuid REFERENCES partner_teams(id) ON DELETE SET NULL,
  completed_at     timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tasks_client_idx ON tasks (client_id, status);

CREATE TABLE IF NOT EXISTS task_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id     uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  actor_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  event       text NOT NULL,
  detail      text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS task_events_task_idx ON task_events (task_id, created_at);

-- ---------------------------------------------------------------------------
-- Audit log
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_log (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id   uuid REFERENCES clients(id) ON DELETE CASCADE,
  user_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  action      text NOT NULL,
  entity      text,
  entity_id   uuid,
  meta        jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_log_client_idx ON audit_log (client_id, created_at DESC);
