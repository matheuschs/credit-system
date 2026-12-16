-- permite saber em que mês cada valor foi pago, inclusive cartão ainda a receber
ALTER TABLE payments ADD created_at TIMESTAMPTZ NOT NULL DEFAULT now();
UPDATE payments p SET created_at = coalesce(p.paid_at, (SELECT s.sold_at FROM sales s WHERE s.id = p.sale_id), p.created_at);
