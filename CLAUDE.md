# The Ledger

Next.js 15 (App Router) expense tracker: Neon Postgres via Drizzle (neon-http), Auth.js v5 credentials + JWT, Tailwind + shadcn. Money is ZAR, formatted `en-ZA`.

## Current work: Salary Mode

The roadmap is `docs/SPEC-salary-mode.md`. It is delivered in phases (§9), one session or PR per phase.

- At the start of a phase: read the spec, plan **only that phase**, list the files to change and any migration, then wait for approval before building.
- Write the pure modules (`src/backend/lib/cycle.ts`, later `budget.ts`) test-first.
- The user works directly against the main Neon database (their choice; it's a personal app). Keep schema changes additive, and ship data migrations as re-runnable SQL in `scripts/`.
- Agent shells can't reach Neon (Node DNS fails), so the user runs `npm run db:push` and the SQL scripts.

## Rules

- **Dates:** store and pass calendar dates as `YYYY-MM-DD` strings. Get "today" with `todayISO()` and cycles with `getCycle()` from `src/backend/lib/cycle.ts` (Africa/Johannesburg). Never derive a date with `toISOString()`.
- **Ownership:** every server action query, including updates to child rows, filters on `user_id = session.user.id`.
- **Multi-step writes:** use `db.batch([...])`, which runs as one transaction on neon-http.
- **Server actions are public endpoints:** never take a user id as an argument. Shared server-only helpers live in `src/backend/lib/server/` (no `"use server"`).
- **Schedules:** occurrences are generated lazily by `ensureOccurrences` (`src/backend/lib/server/occurrences.ts`). Child rows point at the occurrence (`transactions.occurrence_id`, unique), and spend linked to an occurrence is never counted as variable spend.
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
