CREATE TABLE customers (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  full_name VARCHAR(150) NOT NULL CHECK (btrim(full_name) <> ''),
  cpf CHAR(11) NOT NULL CONSTRAINT customers_cpf_unique UNIQUE CHECK (cpf ~ '^[0-9]{11}$'),
  phone VARCHAR(20), street VARCHAR(120), street_number VARCHAR(20), district VARCHAR(120), city VARCHAR(120),
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX customers_name ON customers (lower(full_name));

CREATE TABLE suppliers (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name VARCHAR(150) NOT NULL CHECK (btrim(name) <> ''),
  document VARCHAR(18) CONSTRAINT suppliers_document_unique UNIQUE,
  phone VARCHAR(20), notes TEXT,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE products (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code VARCHAR(50) CONSTRAINT products_code_unique UNIQUE,
  name VARCHAR(150) NOT NULL CHECK (btrim(name) <> ''),
  description TEXT,
  cost_price NUMERIC(12,2) NOT NULL CHECK (cost_price >= 0),
  sale_price NUMERIC(12,2) NOT NULL CHECK (sale_price >= 0),
  stock_quantity INTEGER NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX products_name ON products (lower(name));

-- compras e vendas acrescentam seus tipos e chaves de origem em migrations futuras
CREATE TABLE stock_movements (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id BIGINT NOT NULL REFERENCES products ON DELETE RESTRICT,
  type TEXT NOT NULL CHECK (type IN ('INITIAL', 'ADJUSTMENT')),
  quantity_delta INTEGER NOT NULL CHECK (quantity_delta <> 0),
  balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
  reason TEXT CHECK (type <> 'ADJUSTMENT' OR btrim(coalesce(reason, '')) <> ''),
  user_id BIGINT NOT NULL REFERENCES users ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX stock_movements_product ON stock_movements (product_id, created_at);
CREATE UNIQUE INDEX stock_initial_once ON stock_movements (product_id) WHERE type = 'INITIAL';

CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'histórico não pode ser alterado'; END $$;
CREATE TRIGGER stock_movements_immutable BEFORE UPDATE OR DELETE ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
