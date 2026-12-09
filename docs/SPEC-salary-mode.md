# The Ledger: Salary Mode spec

Status: draft for implementation with Claude Code
Owner: Kovendan
Date: 2026-12-08

## 1. Why

The Ledger was built for a student. It has two jobs: billing parents (Invoice Mode) and a simple allowance budget (Allowance Mode). From 2027 there is a salary, and the app needs to handle:

- a monthly pay cycle anchored to payday (the 25th)
- salary, bonuses (for example a 13th cheque) and other income
- debit orders and scheduled payments that actually generate entries each cycle
- per-category budgets
- savings and investments as their own buckets, kept separate from spending
- a "Safe to Spend" figure that accounts for all of the above

Parent billing stays, but as an optional feature, not a separate mode.

## 2. Principles

1. **Money only moves in three ways: income, expense or transfer.** Savings and investment contributions are transfers, never expenses. That way they don't inflate "spend" or deflate the budget.
2. **The plan and the actuals are separate.** A schedule says what *should* happen. An occurrence is a single instance of it. A transaction is what *did* happen. Safe to Spend uses all three.
3. **Dates are dates.** Store `date` columns as `YYYY-MM-DD` and compute cycles in `Africa/Johannesburg`. Never round-trip through `toISOString()`. This fixes existing bug #3.
4. **No tax engine.** Take net pay and deductions from the payslip. Tax tables change every year and they aren't this app's problem.
5. **Lazy, idempotent generation.** Create occurrences when a cycle is viewed, using upsert on a unique key. Fill gaps for missed cycles. No cron job is needed.

## 3. Modes: merge into one budget core

Replace `app_mode` (INVOICE/ALLOWANCE) with feature flags:

| Flag | Default | Effect |
|---|---|---|
| `feature_budget` | true | Pay cycle, schedules, budgets, Safe to Spend |
| `feature_parent_billing` | false (true for existing INVOICE users) | Billable toggle, Statements, parent links |
| `feature_savings` | true | Savings and investment pots |

Migration: ALLOWANCE users get budget on and billing off. INVOICE users get both on. Keep `app_mode` for one release, then drop it.

## 4. Pay cycle

- `users.payday_day` (1–31; this replaces `allowance_reset_day`, with a migration that copies the value across)
- `users.payday_adjust`: `none` | `prev_business_day` (default). If the 25th falls on a Saturday or Sunday, the cycle starts on the Friday before. Leave SA public holidays for later (store a static list in `src/backend/lib/holidays.ts`).
- A cycle runs from the payday of month N, inclusive, to the payday of month N+1, exclusive.
- A day greater than the month's length is clamped to the last day.
- Put the logic in one pure module, `src/backend/lib/cycle.ts`: `getCycle(date, settings) → { start, end, label }`, `getCycleOffset(n)`, `daysLeft(today)`. It must be unit tested.

## 5. Data model changes (Drizzle)

### 5.1 New and changed tables

**`categories`**: add `kind` (`expense` | `income`), `is_archived`, `sort_order`. Users can create, edit and archive categories, which closes a gap. Global seed categories stay read-only.

**`incomes`**: extend
- `type`: `salary` | `bonus` | `side` | `interest` | `gift` | `refund` | `other`
- `status`: `expected` | `received`
- `gross_amount` (nullable), `net_amount` (rename `amount` → `net_amount`)
- `deductions` jsonb, nullable: `{ paye, uif, retirement, medical, other }`, for display only
- `schedule_id` (nullable FK), `occurrence_id` (nullable FK)

**`schedules`** (replaces `recurring_expenses`, with a migration):
- `name`, `amount`, `direction`: `in` | `out` | `transfer`
- `kind`: `salary` | `debit_order` | `scheduled_payment` | `subscription` | `savings_contribution` | `investment_contribution` | `other`
- `frequency`: `monthly` | `annual` | `weekly` | `once`
- `day_of_month` (1–31) or `on_payday` (bool), `month` (for annual), `weekday` (for weekly)
- `start_date`, `end_date` (nullable), `is_active`
- `category_id` (for `out`), `pot_id` (for `transfer`)
- `auto_confirm` bool: if true, the occurrence becomes a real transaction on its due date; if false, it waits for the user to tick it off
- `amount_is_estimate` bool (for variable debit orders such as electricity)

**`schedule_occurrences`**:
- `schedule_id`, `due_date`, `expected_amount`, `actual_amount` (nullable)
- `status`: `upcoming` | `done` | `skipped`
- `transaction_id` / `income_id` / `pot_movement_id` (whichever applies)
- **unique (`schedule_id`, `due_date`)**

**`budgets`**:
- `category_id`, `amount` (default per cycle), `rollover` bool
- **`budget_overrides`**: `budget_id`, `cycle_start`, `amount` (for a one-off change in a given month)

**`pots`** (savings and investments):
- `name`, `type`: `emergency` | `tfsa` | `retirement` | `brokerage` | `general`
- `target_amount`, `target_date` (nullable), `opening_balance`, `is_archived`
- `annual_contribution_cap` (nullable, set by the user, for example the TFSA annual limit; the app warns when you approach it)

**`pot_movements`**: `pot_id`, `amount` (+ contribution / − withdrawal), `date`, `note`, `occurrence_id`

**`pot_valuations`**: `pot_id`, `value`, `date`. This is a manual market-value snapshot for investments, so growth = latest value − (opening + net contributions).

**`transactions`**: add `type` (`expense` | `refund`), keep the billing fields and use them only when `feature_parent_billing` is on.

### 5.2 Constraints
- Every user-owned table has a `user_id` FK with an index.
- Use `numeric(12,2)` for all money columns. Never use floats in the math: work in cents (integers) in TypeScript.

## 6. Core calculations (`src/backend/lib/budget.ts`, pure and tested)

For a given cycle:

```
income_received   = Σ incomes.received in cycle
income_expected   = Σ incomes.expected in cycle (not yet received)
committed_out     = Σ occurrences(out) in cycle, done + upcoming
committed_save    = Σ occurrences(transfer) in cycle, done + upcoming
                    + ad-hoc pot contributions in cycle
variable_spend    = Σ expense transactions in cycle NOT linked to an occurrence
                    − refunds
safe_to_spend     = income_received − committed_out − committed_save − variable_spend
per_day           = safe_to_spend / days_left (floored at 0)
```

Budget view per category: `budget (with override and rollover) − spent in category`. Status is ok when under 80%, warn from 80% to 100%, and over above 100%.

Unallocated (zero-based check): `expected net income − committed_out − committed_save − Σ budgets`. This shows "R x not yet given a job".

Bonuses are excluded from Safe to Spend by default. They land in a "Windfall" card (see 7.4) until allocated.

## 7. Features and screens

### 7.1 Onboarding: "Start salary setup" wizard (Settings, and shown once after the migration)
1. Payday (default 25, previous business day)
2. Salary: gross, net and optional deductions breakdown → creates a `schedule(kind=salary, direction=in, on_payday)`
3. Debit orders and subscriptions (quick-add list)
4. Savings and investment pots, plus monthly contributions → transfer schedules
5. Budgets per category, with a live "unallocated" counter

### 7.2 Dashboard (budget core)
- Hero card: **Safe to Spend** plus per-day figure and days to payday
- Strip: Income / Committed / Saved / Spent for this cycle
- "Due before payday": upcoming occurrences with tick-off buttons
- Budget bars, top 5 categories
- Pots summary: total saved this cycle and progress toward goals
- If parent billing is on: the existing billable card (fix the subtitle bug #5)

### 7.3 Schedule (`/schedule`)
- A list grouped by cycle, with a calendar view later
- Actions on an occurrence: mark done (edit the actual amount), skip, or change only this one
- Actions on a schedule: create, edit, pause, end, and "apply change from date X" (future occurrences only)

### 7.4 Income (`/income`)
- Payslip history per cycle (gross, deductions, net)
- Bonuses and extra income: when you log a bonus, an **allocation sheet** opens to split it across pots, a "spend" budget and "leave unallocated". Save presets (for example 50% emergency, 30% invest, 20% fun).

### 7.5 Budgets (`/budgets`)
- Category envelopes, per-cycle override, rollover toggle, unallocated counter

### 7.6 Savings & Investments (`/pots`)
- Per pot: balance, contributions this tax year (March–February), cap warning, goal progress with "R x/month needed to hit target by date", valuation entry and growth

### 7.7 Analytics (extend the existing page)
- Savings rate per cycle = committed_save / income_received
- Fixed vs variable vs saved, by cycle
- Net worth line = Σ pot values (latest valuation, otherwise book balance)
- Analytics should use cycles, not calendar months, when the budget feature is on

### 7.8 Add (`/add`)
- Tabs: Expense / Income / Transfer (to or from a pot)
- The billable toggle shows only when parent billing is on

## 8. Server actions
Each action checks that `user_id = session.user.id` on **every** query it runs, including child rows. Use `db.batch([...])` (Drizzle on neon-http runs a batch as one transaction) for multi-step writes. Apply this to statements as well, which fixes bug #4.

- `ensureOccurrences(cycleStart, cycleEnd)`: idempotent `insert … on conflict do nothing`, called by dashboard and schedule reads. Auto-confirms due items that have `auto_confirm=true`.
- `completeOccurrence(id, actualAmount?)`: creates the linked transaction, income or pot movement in one batch.
- `skipOccurrence(id)`, `editSchedule(id, patch, { fromDate })`
- `logIncome`, `allocateWindfall(incomeId, splits[])`
- CRUD for categories, budgets, budget overrides, pots, pot movements and valuations

## 9. Phased delivery (one Claude Code session or PR each)

**Phase 0: Hardening (do first)**
- Rotate the leaked secrets, strip `.env.example`, add the ownership check in `markInvoicePaid`
- Delete dead code (`analytics-client.tsx`, unused tooltips, empty folders, `supabase/`, `update-imports.js`), merge the two `cn` helpers
- Add Vitest + a GitHub Actions workflow (typecheck, lint, test)
- Fix the date handling (bug #3) with tests
- Done when: CI is green and the `cycle.ts` tests cover the 25th on a Saturday or Sunday, payday 31 in February, and a December→January rollover

**Phase 1: Pay cycle + schedules**
- `payday_day`/`payday_adjust`, the `cycle.ts` module, the `schedules` + `schedule_occurrences` tables, the migration from `recurring_expenses`, `ensureOccurrences`, and the `/schedule` page
- Done when: a debit order on the 1st appears once per cycle, regenerating creates no duplicates, and marking it done creates exactly one transaction

**Phase 2: Income**
- Income types and statuses, the payslip fields, the salary schedule, the `/income` page, and the bonus allocation sheet (after Phase 4, the pot splits can be hooked up)
- Done when: salary appears as expected on payday and moves to received once confirmed, and bonuses are excluded from Safe to Spend until allocated

**Phase 3: Categories + budgets**
- Category CRUD, the `budgets` + overrides tables, the `/budgets` page, and the unallocated counter
- Done when: rollover carries the unspent amount into the next cycle, and an override applies to one cycle only

**Phase 4: Pots**
- The `pots`, `pot_movements` and `pot_valuations` tables, the Transfer tab, contribution schedules, the `/pots` page, and tax-year contribution tracking and cap warnings
- Done when: transfers never show up in spend totals, and growth = value − (opening + net contributions)

**Phase 5: Dashboard + mode merge**
- The new dashboard, feature flags replacing `app_mode`, the onboarding wizard, and the Settings toggles
- Done when: existing INVOICE users still see Statements, and the parent view is unchanged

**Phase 6: Analytics + polish**
- Cycle-based analytics, savings rate, net worth, PDF report updates, and a README rewrite

## 10. Out of scope (v1)
- Bank feeds or automatic imports (CSV import from bank statements is a good v2 item)
- Tax calculation, SARS tables, and automatic tax-year limits (caps are entered by the user)
- Live investment prices
- Credit cards and multiple bank accounts (v2: an `accounts` table plus `account_id` on transactions)
- Multi-currency

## 11. Open questions
1. Do you need to track a credit card separately from your current account in v1? If so, `accounts` moves into Phase 1.
2. Should parent billing stay at all once you're earning, or be archived as read-only history?
3. Should debit orders auto-confirm by default, or wait for a tick-off? The proposed default is auto for fixed amounts and manual for estimates.
4. Is the bonus paid in the same month as payday (for example the December cycle)? This only affects the wizard defaults.

## 12. Working with Claude Code
- Put this file at `docs/SPEC-salary-mode.md` and reference it from `CLAUDE.md`.
- Start each phase with: *"Read docs/SPEC-salary-mode.md. Plan Phase N only. List the files you'll change and the migration, then wait."* Approve the plan, then let it build.
- Write the pure modules (`cycle.ts`, `budget.ts`) test-first. They are where the bugs will be.
- Run `npm run db:push` against a Neon **branch**, not main, until each phase is done.
