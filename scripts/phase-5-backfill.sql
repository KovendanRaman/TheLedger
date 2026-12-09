-- HISTORICAL: this script ran before Phase 6, which dropped the columns/tables
-- it reads (app_mode, allowance_reset_day, recurring_expenses). Kept for the
-- record; it can't be run against the current schema.
--
-- Phase 5 backfill (docs/SPEC-salary-mode.md §3).
-- Run ONCE, right after `npm run db:push`.
--
-- The new feature_* columns default to: budget on, parent billing off, savings on.
-- That is already right for Allowance users. Invoice users keep Statements by
-- getting parent billing switched on.
--
-- The `onboarded_at IS NULL` guard means re-running it later won't undo a
-- choice made after setup (finishing or skipping the wizard sets onboarded_at).

UPDATE users
SET feature_parent_billing = true
WHERE app_mode = 'INVOICE'
  AND onboarded_at IS NULL;

-- Check:
-- SELECT email, app_mode, feature_budget, feature_parent_billing, feature_savings FROM users;
