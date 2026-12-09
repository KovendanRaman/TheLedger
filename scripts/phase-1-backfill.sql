-- HISTORICAL: this script ran before Phase 6, which dropped the columns/tables
-- it reads (app_mode, allowance_reset_day, recurring_expenses). Kept for the
-- record; it can't be run against the current schema.
--
-- Phase 1 backfill (docs/SPEC-salary-mode.md §9, Phase 1).
-- Run AFTER `npm run db:push` has created the new tables and columns.
-- Safe to run more than once:
--   * a user who already has an account is treated as migrated (steps 1–2);
--   * schedules reuse the recurring_expenses ids (step 4: ON CONFLICT DO NOTHING).

BEGIN;

-- 1. Pay cycle: copy the allowance reset day so existing cycles don't move.
--    New users get the column defaults (25th, previous business day).
UPDATE users u
SET payday_day = u.allowance_reset_day,
    payday_adjust = 'none'
WHERE NOT EXISTS (SELECT 1 FROM accounts a WHERE a.user_id = u.id);

-- 2. One default account per user.
INSERT INTO accounts (user_id, name, type, is_default)
SELECT u.id, 'Current account', 'current', true
FROM users u
WHERE NOT EXISTS (SELECT 1 FROM accounts a WHERE a.user_id = u.id);

-- 3. Put existing transactions and income in the default account.
UPDATE transactions t
SET account_id = a.id
FROM accounts a
WHERE a.user_id = t.user_id AND a.is_default AND t.account_id IS NULL;

UPDATE incomes i
SET account_id = a.id
FROM accounts a
WHERE a.user_id = i.user_id AND a.is_default AND i.account_id IS NULL;

-- 4. Debit orders become monthly outgoing schedules (same ids).
INSERT INTO schedules (
  id, user_id, name, amount, direction, kind, frequency, day_of_month,
  start_date, is_active, account_id, auto_confirm, created_at
)
SELECT
  r.id, r.user_id, r.name, r.amount, 'out', 'debit_order', 'monthly',
  LEAST(GREATEST(r.billing_date, 1), 31),
  r.created_at::date, r.is_active, a.id, true, r.created_at
FROM recurring_expenses r
LEFT JOIN accounts a ON a.user_id = r.user_id AND a.is_default
ON CONFLICT (id) DO NOTHING;

COMMIT;

-- Check: these two counts should match.
-- SELECT (SELECT count(*) FROM recurring_expenses) AS old, (SELECT count(*) FROM schedules WHERE kind = 'debit_order') AS migrated;
