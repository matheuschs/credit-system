ALTER TABLE sales
  ADD financed_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (financed_amount >= 0),
  ADD CHECK (financed_amount <= subtotal - discount),
  ADD CHECK (financed_amount = 0 OR customer_id IS NOT NULL);
CREATE TABLE installments (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sale_id BIGINT NOT NULL REFERENCES sales,
  number SMALLINT NOT NULL CHECK (number > 0),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  due_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'CANCELLED')),
  UNIQUE (sale_id, number)
);
CREATE INDEX installments_due ON installments (due_date) WHERE status = 'ACTIVE';
ALTER TABLE payments
  ALTER sale_id DROP NOT NULL,
  ADD kind TEXT NOT NULL DEFAULT 'SALE' CHECK (kind IN ('SALE', 'INSTALLMENT')),
  ADD customer_id BIGINT REFERENCES customers,
  ADD CHECK ((kind = 'SALE') = (sale_id IS NOT NULL)),
  ADD CHECK (kind = 'SALE' OR customer_id IS NOT NULL);
CREATE TABLE payment_allocations (
  payment_id BIGINT NOT NULL REFERENCES payments,
  installment_id BIGINT NOT NULL REFERENCES installments,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  interest_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (interest_amount >= 0),
  fine_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (fine_amount >= 0),
  discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  PRIMARY KEY (payment_id, installment_id)
);
CREATE INDEX allocations_installment ON payment_allocations (installment_id);
-- cartão a receber já quita a parcela do cliente
CREATE VIEW v_installment_balances AS
SELECT i.*, s.customer_id,
  (i.amount + coalesce(sum(a.interest_amount + a.fine_amount - a.discount_amount - a.amount), 0))::numeric(12,2) AS balance
FROM installments i
JOIN sales s ON s.id = i.sale_id
LEFT JOIN (payment_allocations a JOIN payments p ON p.id = a.payment_id AND p.status <> 'REVERSED') ON a.installment_id = i.id
GROUP BY i.id, s.customer_id;
