-- Built-in (read-only) categories, shared by every user (user_id = NULL).
-- Run once on a fresh database, after `npm run db:push`.

INSERT INTO categories (user_id, name, color) VALUES
  (NULL, 'Fuel',          '#f59e0b'),
  (NULL, 'Groceries',     '#10b981'),
  (NULL, 'Fast Food',     '#ef4444'),
  (NULL, 'Transport',     '#3b82f6'),
  (NULL, 'Stationery',    '#8b5cf6'),
  (NULL, 'Clothing',      '#ec4899'),
  (NULL, 'Accommodation', '#14b8a6'),
  (NULL, 'Entertainment', '#f97316'),
  (NULL, 'Other',         '#6b7280');
