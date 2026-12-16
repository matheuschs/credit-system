ALTER TABLE expense_categories ADD kind TEXT NOT NULL DEFAULT 'ACCOUNT' CHECK (kind IN ('ACCOUNT', 'EXPENSE'));
INSERT INTO expense_categories (name, classification, kind)
SELECT n, c, 'EXPENSE' FROM unnest(ARRAY['Alimentação','Transporte','Manutenção','Material','Lazer','Outros gastos']) n,
  unnest(ARRAY['BUSINESS','PERSONAL']) c
ON CONFLICT DO NOTHING;

CREATE TABLE expenses (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  description VARCHAR(190) NOT NULL CHECK (btrim(description) <> ''),
  classification TEXT NOT NULL,
  category_id BIGINT NOT NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  payment_method_id BIGINT NOT NULL REFERENCES payment_methods,
  paid_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id BIGINT NOT NULL REFERENCES users,
  status TEXT NOT NULL DEFAULT 'VALID' CHECK (status IN ('VALID', 'REVERSED')),
  reversed_at TIMESTAMPTZ, reversed_by BIGINT REFERENCES users, reversal_reason TEXT,
  FOREIGN KEY (category_id, classification) REFERENCES expense_categories (id, classification),
  CHECK (status = 'VALID' OR (reversed_at IS NOT NULL AND reversed_by IS NOT NULL AND reversal_reason IS NOT NULL))
);
CREATE INDEX expenses_period ON expenses (classification, paid_at);

ALTER TABLE cash_transactions
  DROP CONSTRAINT cash_transactions_source_type_check,
  ADD CONSTRAINT cash_transactions_source_type_check CHECK (source_type IN ('ACCOUNT_PAYMENT', 'PAYMENT', 'EXPENSE', 'OPENING', 'MANUAL')),
  ADD expense_id BIGINT REFERENCES expenses,
  ADD CHECK ((source_type = 'EXPENSE') = (expense_id IS NOT NULL));
CREATE UNIQUE INDEX cash_expense_once ON cash_transactions (expense_id) WHERE reversal_of_id IS NULL;
