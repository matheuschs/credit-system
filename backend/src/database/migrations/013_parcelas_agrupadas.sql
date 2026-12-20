-- liga as parcelas de uma mesma conta: serie, numero da parcela e total de parcelas
ALTER TABLE accounts_payable ADD series_id BIGINT, ADD installment_number SMALLINT, ADD installment_total SMALLINT;
WITH parsed AS (
  SELECT id, user_id, created_at, regexp_replace(description, ' \(\d+/\d+\)$', '') AS base,
         (regexp_match(description, ' \((\d+)/(\d+)\)$'))[1]::int AS n, (regexp_match(description, ' \((\d+)/(\d+)\)$'))[2]::int AS total
  FROM accounts_payable WHERE description ~ ' \(\d+/\d+\)$'
), grouped AS (
  SELECT id, n, total, min(id) OVER (PARTITION BY user_id, created_at, base, total) AS first FROM parsed
)
UPDATE accounts_payable a SET series_id = g.first, installment_number = g.n, installment_total = g.total FROM grouped g WHERE a.id = g.id;
CREATE INDEX accounts_series ON accounts_payable (series_id);

-- a visão precisa ser refeita para enxergar as colunas novas
DROP VIEW v_account_balances;
CREATE VIEW v_account_balances AS
SELECT a.*, coalesce(sum(p.amount), 0)::numeric(12,2) AS paid_amount,
       (a.amount - coalesce(sum(p.amount), 0))::numeric(12,2) AS balance
FROM accounts_payable a LEFT JOIN account_payments p ON p.account_id = a.id AND p.status = 'VALID'
GROUP BY a.id;
