CREATE TABLE sales (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id BIGINT REFERENCES customers,
  user_id BIGINT NOT NULL REFERENCES users,
  subtotal NUMERIC(12,2) NOT NULL DEFAULT 0,
  discount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  total_amount NUMERIC(12,2) GENERATED ALWAYS AS (subtotal - discount) STORED,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'CONFIRMED', 'CANCELLED')),
  sold_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ, cancelled_by BIGINT REFERENCES users, cancel_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (discount <= subtotal),
  CHECK (status <> 'CONFIRMED' OR sold_at IS NOT NULL)
);
CREATE INDEX sales_sold_at ON sales (sold_at);
CREATE TABLE sale_items (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sale_id BIGINT NOT NULL REFERENCES sales,
  product_id BIGINT NOT NULL REFERENCES products,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(12,2) NOT NULL CHECK (unit_price >= 0),
  unit_cost NUMERIC(12,2) NOT NULL,
  line_total NUMERIC(12,2) GENERATED ALWAYS AS (quantity * unit_price) STORED,
  UNIQUE (sale_id, product_id)
);
CREATE TABLE payments (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sale_id BIGINT NOT NULL REFERENCES sales,
  payment_method_id BIGINT NOT NULL REFERENCES payment_methods,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  received_amount NUMERIC(12,2) CHECK (received_amount > 0 AND received_amount <= amount),
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'VALID', 'REVERSED')),
  paid_at TIMESTAMPTZ,
  user_id BIGINT NOT NULL REFERENCES users,
  reversed_at TIMESTAMPTZ, reversed_by BIGINT REFERENCES users, reversal_reason TEXT,
  CHECK (status <> 'VALID' OR (paid_at IS NOT NULL AND received_amount IS NOT NULL))
);
CREATE INDEX payments_sale ON payments (sale_id);

DO $$ DECLARE c record; BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'stock_movements'::regclass AND contype = 'c'
    AND (pg_get_constraintdef(oid) LIKE '%purchase_item_id%' OR conname = 'stock_movements_type_check')
  LOOP EXECUTE format('ALTER TABLE stock_movements DROP CONSTRAINT %I', c.conname); END LOOP;
END $$;
ALTER TABLE stock_movements
  ADD sale_item_id BIGINT REFERENCES sale_items,
  ADD CONSTRAINT stock_movements_type_check CHECK (type IN ('INITIAL', 'ADJUSTMENT', 'PURCHASE', 'SALE', 'REVERSAL')),
  ADD CONSTRAINT stock_origin CHECK (
    num_nonnulls(purchase_item_id, sale_item_id) = CASE WHEN type IN ('INITIAL', 'ADJUSTMENT') THEN 0 ELSE 1 END
    AND (type <> 'PURCHASE' OR purchase_item_id IS NOT NULL) AND (type <> 'SALE' OR sale_item_id IS NOT NULL));
CREATE UNIQUE INDEX stock_sale_item_once ON stock_movements (sale_item_id) WHERE reversal_of_id IS NULL;

ALTER TABLE cash_transactions
  DROP CONSTRAINT cash_transactions_source_type_check,
  ADD CONSTRAINT cash_transactions_source_type_check CHECK (source_type IN ('ACCOUNT_PAYMENT', 'PAYMENT', 'OPENING', 'MANUAL')),
  ADD payment_id BIGINT REFERENCES payments,
  ADD CHECK ((source_type = 'PAYMENT') = (payment_id IS NOT NULL));
CREATE UNIQUE INDEX cash_sale_payment_once ON cash_transactions (payment_id) WHERE reversal_of_id IS NULL;
