# The Ledger

A personal money app built around your **pay cycle**. It tracks salary and other income, debit orders, everyday spending, budgets, and savings and investments, and turns them into one number: **Safe to Spend** until your next payday. Parent billing (send a parent a live statement of billable expenses) is still there as an optional feature.

Amounts are in South African rand (ZAR, `en-ZA` formatting), and dates and pay cycles follow South African time and public holidays.

---

## Features

| Area | What it does |
|---|---|
| **Pay cycle** | Runs from one payday to the next. Payday can be any day (29–31 fall on the last day of short months), and can move back to the previous business day when it lands on a weekend or SA public holiday. |
| **Safe to Spend** | Income received − scheduled payments − money moved to savings − everyday spending, for the current cycle, with a per-day figure and days to payday. Expected income is shown but never counted until it lands. |
| **Schedule** | Debit orders, subscriptions, salary and savings contributions as repeating schedules (monthly, yearly, weekly, once, or "on payday"). Each one creates a dated occurrence you can mark paid, skip, or change one at a time. They can confirm automatically on the due date. |
| **Income** | Payslip history per cycle (gross, PAYE, UIF, retirement, medical, net), other income, and expected income. Bonuses are held back from Safe to Spend until you allocate them: release to spend, keep aside, or split into pots, with saved presets. |
| **Budgets** | Per-category envelopes for everyday spending, with one-off changes for a single cycle, rollover of unspent money, and a "not yet given a job" counter. Built-in categories plus your own. |
| **Savings & investments** | Pots (emergency fund, TFSA, retirement, investments, general) with goals ("R x a month to get there"), market-value updates and growth, and contributions per SA tax year (March–February) against a yearly limit. |
| **Accounts & transfers** | Current, savings, credit card and cash accounts with balances. Transfers between accounts (e.g. a card repayment) and into or out of pots are never counted as spending. |
| **Analytics** | Per pay cycle: income vs fixed / everyday / saved, savings rate, spending by category, budget vs actual, and net worth over time (pots, optionally plus accounts). Includes a table view and a PDF cycle report. |
| **Parent billing** *(optional)* | Mark expenses as billable, group them into statements, and share login-free links so a parent can see what's outstanding. |
| **Setup wizard** | Payday → salary → debit orders → savings → budgets, with a live plan. Shown once; it can be re-run from Settings. |

Features can be switched on and off in **Settings → Features**: Budgeting, Savings & investments, and Parent billing. Nothing is deleted when one is switched off.

---

## Tech stack

| Layer | Technology |
|---|---|
| Framework | Next.js 15 (App Router), React 19, TypeScript |
| Styling | Tailwind CSS + shadcn/Radix primitives, Framer Motion |
| Database | Neon (serverless Postgres) over HTTP |
| ORM | Drizzle ORM (`db.batch` for atomic multi-step writes) |
| Auth | Auth.js v5: Credentials provider, bcrypt, JWT sessions |
| Charts / PDF | Recharts; jsPDF + jspdf-autotable |
| Tests / CI | Vitest; GitHub Actions (typecheck, lint, test on Node 22) |

---

## Getting started

### 1. Install

```bash
npm install
```

### 2. Environment

Copy `.env.example` to `.env.local` and fill it in:

| Variable | Description |
|---|---|
| `DATABASE_URL` | Neon **pooled** connection string (Neon console → Connection Details → Pooled). |
| `AUTH_SECRET` | Random secret for signing sessions. Generate with `npx auth secret`. |
| `NEXT_PUBLIC_USE_MOCK_DATA` | `true` runs the whole app on built-in sample data, with no database or login needed. |
| `NEXT_PUBLIC_APP_URL` | *(optional)* Public URL for page metadata, `robots.txt` and the sitemap. Share links use the address you open the app on. |

In production (Vercel), also set `AUTH_URL` to the deployed URL.

### 3. Database

On a fresh Neon database:

```bash
npm run db:push
```

Then run `scripts/seed-categories.sql` once in the Neon SQL editor to add the built-in categories.

> `scripts/phase-1-backfill.sql` and `scripts/phase-5-backfill.sql` were one-off migrations for the original database. They're kept for the record and don't apply to a fresh install.

### 4. Run

```bash
npm run dev
```

Open <http://localhost:3000>. A new account goes straight to the setup wizard.

---

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build / server |
| `npm run typecheck` | `next typegen` + `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm test` / `npm run test:watch` | Vitest (pure modules) |
| `npm run db:push` | Apply `src/backend/lib/db/schema.ts` to the database |
| `npm run db:studio` | Drizzle Studio |

---

## Architecture

```
src/
├── app/
│   ├── (app)/            # Signed-in pages: dashboard, expenses (Activity), add, schedule,
│   │                     #   income, budgets, pots, invoices, analytics, settings, setup
│   ├── (auth)/           # login, signup
│   ├── (print)/          # printable statement
│   └── view/[key]/       # public parent statement (share link)
├── backend/
│   ├── actions/          # Server actions ("use server"): every export is a public endpoint
│   └── lib/
│       ├── cycle.ts      # Pay cycles, payday rules, Johannesburg "today"
│       ├── holidays.ts   # SA public holidays
│       ├── schedule.ts   # Recurrence rules → occurrence dates
│       ├── budget.ts     # Safe to Spend, envelopes, rollover, windfalls, payslips
│       ├── pots.ts       # Pot value, growth, tax year, caps, goals
│       ├── analytics.ts  # Per-cycle series, savings rate, net worth
│       ├── features.ts   # Feature switches → navigation and page access
│       ├── money.ts      # Cents arithmetic and amount parsing
│       ├── server/       # Server-only helpers (sessions, occurrences, envelopes, …)
│       └── db/schema.ts  # Drizzle schema
└── frontend/             # Components, providers, PDF generators
```

The files directly under `src/backend/lib/` are **pure** (no database, no React) and unit-tested. The rules about money live there, and pages and actions call them.

### Conventions

- **Dates** are `YYYY-MM-DD` strings. Use `todayISO()` and `getCycle()` from `cycle.ts`; never derive a date with `toISOString()`.
- **Money** is `numeric(12,2)` in the database, and arithmetic is done in integer cents.
- **Ownership:** every query filters on the signed-in user, including child rows. Server actions never take a user id argument.
- **Atomic writes** use `db.batch([...])`.
- **Schedules** generate occurrences lazily and idempotently: `ensureOccurrences`, unique `(schedule_id, scheduled_date)`. What actually happened is a transaction, income, pot movement or account transfer, each with a unique `occurrence_id`.
- **Transfers are never spending or income:** they live in `pot_movements` and `account_transfers`.
- **Budgets** cover everyday spending only (transactions not linked to a schedule).

More detail in [`CLAUDE.md`](./CLAUDE.md). The full design is in [`docs/SPEC-salary-mode.md`](./docs/SPEC-salary-mode.md).

---

## Mock mode

`NEXT_PUBLIC_USE_MOCK_DATA=true` serves every page from `src/backend/lib/mock-data.ts`. All features are on, and anything that would change data shows a notice instead. This is useful for UI work and demos without a database.
