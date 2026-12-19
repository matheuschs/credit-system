INSERT INTO expense_categories (name, classification, kind) VALUES
  ('Gasolina', 'BUSINESS', 'EXPENSE'), ('Gasolina', 'PERSONAL', 'EXPENSE')
ON CONFLICT DO NOTHING;
