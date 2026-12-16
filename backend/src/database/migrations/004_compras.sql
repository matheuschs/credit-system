CREATE TABLE purchases (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  supplier_id BIGINT NOT NULL REFERENCES suppliers,
  user_id BIGINT NOT NULL REFERENCES users,
  purchase_date DATE NOT NULL,
  total_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'CONFIRMED', 'CANCELLED')),
  confirmed_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ, cancelled_by BIGINT REFERENCES users, cancel_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (status <> 'CONFIRMED' OR confirmed_at IS NOT NULL),
  CHECK (status <> 'CANCELLED' OR (cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL AND cancel_reason IS NOT NULL))
);
CREATE TABLE purchase_items (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  purchase_id BIGINT NOT NULL REFERENCES purchases,
  product_id BIGINT NOT NULL REFERENCES products,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_cost NUMERIC(12,2) NOT NULL CHECK (unit_cost >= 0),
  line_total NUMERIC(12,2) GENERATED ALWAYS AS (quantity * unit_cost) STORED,
  UNIQUE (purchase_id, product_id)
);
ALTER TABLE accounts_payable ADD purchase_id BIGINT REFERENCES purchases;
CREATE INDEX accounts_purchase ON accounts_payable (purchase_id);

ALTER TABLE stock_movements
  ADD purchase_item_id BIGINT REFERENCES purchase_items,
  ADD reversal_of_id BIGINT UNIQUE REFERENCES stock_movements,
  DROP CONSTRAINT stock_movements_type_check,
  ADD CONSTRAINT stock_movements_type_check CHECK (type IN ('INITIAL', 'ADJUSTMENT', 'PURCHASE', 'REVERSAL')),
  ADD CHECK ((type IN ('PURCHASE', 'REVERSAL')) = (purchase_item_id IS NOT NULL));
CREATE UNIQUE INDEX stock_purchase_item_once ON stock_movements (purchase_item_id) WHERE reversal_of_id IS NULL;
