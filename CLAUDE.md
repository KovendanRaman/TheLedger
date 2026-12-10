# The Ledger

Next.js 15 (App Router) expense tracker: Neon Postgres via Drizzle (neon-http), Auth.js v5 credentials + JWT, Tailwind + shadcn. Money is ZAR, formatted `en-ZA`.

## Current work: Salary Mode

The roadmap is `docs/SPEC-salary-mode.md`. It is delivered in phases (§9), one commit per phase, all on the single branch `feat/salary-mode`, which is PR'd into `main`. Don't create per-phase branches.

- At the start of a phase: read the spec, plan **only that phase**, list the files to change and any migration, then wait for approval before building.
- Write the pure modules (`src/backend/lib/cycle.ts`, later `budget.ts`) test-first.
- The user works directly against the main Neon database (their choice; it's a personal app). Keep schema changes additive, and ship data migrations as re-runnable SQL in `scripts/`.
- Agent shells can't reach Neon (Node DNS fails), so the user runs `npm run db:push` and the SQL scripts.

## Rules

- **Paydays** with `prev_business_day` skip weekends and SA public holidays (`holidays.ts`; add newly declared one-off holidays to `DECLARED_HOLIDAYS`).
- **Dates:** store and pass calendar dates as `YYYY-MM-DD` strings. Get "today" with `todayISO()` and cycles with `getCycle()` from `src/backend/lib/cycle.ts` (Africa/Johannesburg). Never derive a date with `toISOString()`.
- **Ownership:** every server action query, including updates to child rows, filters on `user_id = session.user.id`.
- **Multi-step writes:** use `db.batch([...])`, which runs as one transaction on neon-http.
- **Server actions are public endpoints:** never take a user id as an argument. Shared server-only helpers live in `src/backend/lib/server/` (no `"use server"`).
- **Schedules:** occurrences are generated lazily by `ensureOccurrences` (`src/backend/lib/server/occurrences.ts`). Child rows point at the occurrence (`transactions.occurrence_id` / `incomes.occurrence_id`, both unique; see `actualInsert`), and spend linked to an occurrence is never counted as variable spend.
- **Safe to Spend** is computed only in `src/backend/lib/budget.ts` (`computeCycleBudget`). Expected income is reported, never counted; bonuses count only through `income_allocations` with target `spend`.
- **Pop-ups and sheets** must have `role="dialog" aria-modal="true"` and sit at `z-[60]` or above. The mobile bottom nav (`z-50`) hides itself while any such dialog is open, or while a text field has focus (the keyboard is up).
- **Features, not modes:** `users.app_mode` has been dropped. Gate UI on `useFeatures().features` (`budget`, `parentBilling`, `savings`) and server code on the `feature_*` columns. Navigation and page access come from `src/backend/lib/features.ts` (`navItems`, `mobileNav`, `routeAllowed`); the `(app)` layout's `FeatureGate` blocks pages whose feature is off. `/setup` shows once (until `onboarded_at` is set).
- **Transfers are never spending or income.** Pot contributions/withdrawals live in `pot_movements` (signed), moves between accounts in `account_transfers`; neither touches `transactions` or `incomes`. One-off pot movements count as `committed_save` (net of withdrawals); bonus-funded ones (`allocation_id`) and account transfers don't affect Safe to Spend. Pot maths (value, growth, SA tax year, caps, goals) is in `src/backend/lib/pots.ts`.
- **Budgets** cover variable spending only (transactions with no `occurrence_id`); scheduled payments are already committed. Effective amounts and rollover are worked out on read (`effectiveBudgets` in `budget.ts`, called from `getBudgetView`), never stored. Overrides are keyed by cycle start date. Built-in categories (`user_id` null) are read-only.
- `incomes.netAmount` maps to the DB column `amount` (deliberately not renamed). `schema.ts` must use relative imports: drizzle-kit doesn't resolve `@/`.
- **Accounts:** every transaction, income and schedule is tagged with an account via `resolveAccountId`; edits that don't send `account_id` keep the current one.
- **Money:** `numeric(12,2)` in the DB; add up in integer cents in TypeScript.
- `cn` and formatters live in `src/backend/lib/utils.ts`. UI primitives live in `src/frontend/components/ui`.

## Commands

- `npm run dev`, `npm run typecheck`, `npm run lint`, `npm test`
- CI (`.github/workflows/ci.yml`) runs typecheck, lint and test on Node 22.
- `NEXT_PUBLIC_USE_MOCK_DATA=true` runs the app on `src/backend/lib/mock-data.ts` with no DB or auth.

## Environment notes

- npm installs can fail in agent shells with TLS errors. If that happens, ask the user to run the install.
- The user's shell is Windows PowerShell 5.1: give commands without `&&`.
- To screenshot a page, use local Chrome headless with `--run-all-compositor-stages-before-draw --virtual-time-budget=30000` (without it, framer-motion fade-ins stay at opacity 0).
- To smoke-test UI, run `NEXT_PUBLIC_USE_MOCK_DATA=true npx next dev -p 3123` in the background. Stopping the task leaves the Next node process listening; kill whatever owns port 3123 afterwards.
