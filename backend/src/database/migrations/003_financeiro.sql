CREATE TABLE expense_categories (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name VARCHAR(60) NOT NULL CHECK (btrim(name) <> ''),
  classification TEXT NOT NULL CHECK (classification IN ('PERSONAL', 'BUSINESS')),
  active BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (id, classification)
);
CREATE UNIQUE INDEX categories_name_unique ON expense_categories (classification, lower(name));
INSERT INTO expense_categories (name, classification)
SELECT n, c FROM unnest(ARRAY['Água','Energia','Cartão de crédito','Financiamento','Outras contas']) n,
  unnest(ARRAY['BUSINESS','PERSONAL']) c;
INSERT INTO expense_categories (name, classification) VALUES ('Mercadorias', 'BUSINESS');

CREATE TABLE accounts_payable (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  description VARCHAR(200) NOT NULL CHECK (btrim(description) <> ''),
  supplier_id BIGINT REFERENCES suppliers,
  classification TEXT NOT NULL,
  category_id BIGINT NOT NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  due_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'CANCELLED')),
  user_id BIGINT NOT NULL REFERENCES users,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (category_id, classification) REFERENCES expense_categories (id, classification)
);
CREATE INDEX accounts_due ON accounts_payable (due_date) WHERE status = 'ACTIVE';

CREATE TABLE account_payments (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id BIGINT NOT NULL REFERENCES accounts_payable,
  payment_method_id BIGINT NOT NULL REFERENCES payment_methods,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  paid_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id BIGINT NOT NULL REFERENCES users,
  status TEXT NOT NULL DEFAULT 'VALID' CHECK (status IN ('VALID', 'REVERSED')),
  reversed_at TIMESTAMPTZ, reversed_by BIGINT REFERENCES users, reversal_reason TEXT,
  CHECK (status = 'VALID' OR (reversed_at IS NOT NULL AND reversed_by IS NOT NULL AND reversal_reason IS NOT NULL))
);
CREATE INDEX account_payments_account ON account_payments (account_id);

CREATE TABLE cash_transactions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  direction TEXT NOT NULL CHECK (direction IN ('IN', 'OUT')),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  description VARCHAR(200) NOT NULL,
  payment_method_id BIGINT REFERENCES payment_methods,
  money_location TEXT NOT NULL CHECK (money_location IN ('DRAWER', 'BANK')),
  source_type TEXT NOT NULL CHECK (source_type IN ('ACCOUNT_PAYMENT', 'OPENING', 'MANUAL')),
  account_payment_id BIGINT REFERENCES account_payments,
  reversal_of_id BIGINT UNIQUE REFERENCES cash_transactions,
  user_id BIGINT NOT NULL REFERENCES users,
  CHECK ((source_type = 'ACCOUNT_PAYMENT') = (account_payment_id IS NOT NULL))
);
CREATE INDEX cash_occurred ON cash_transactions (occurred_at);
CREATE UNIQUE INDEX cash_payment_once ON cash_transactions (account_payment_id) WHERE reversal_of_id IS NULL;
CREATE UNIQUE INDEX cash_opening_once ON cash_transactions (money_location) WHERE source_type = 'OPENING' AND reversal_of_id IS NULL;
CREATE TRIGGER cash_immutable BEFORE UPDATE OR DELETE ON cash_transactions FOR EACH ROW EXECUTE FUNCTION forbid_change();

CREATE TABLE idempotency_keys (
  user_id BIGINT NOT NULL REFERENCES users ON DELETE CASCADE,
  key UUID NOT NULL,
  request_hash CHAR(64) NOT NULL,
  response_body JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);

CREATE VIEW v_account_balances AS
SELECT a.*, coalesce(sum(p.amount), 0)::numeric(12,2) AS paid_amount,
       (a.amount - coalesce(sum(p.amount), 0))::numeric(12,2) AS balance
FROM accounts_payable a LEFT JOIN account_payments p ON p.account_id = a.id AND p.status = 'VALID'
GROUP BY a.id;
