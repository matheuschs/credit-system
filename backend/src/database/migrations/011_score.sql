-- cada mudança de vencimento fica registrada; "penalize" = false marca correção feita pelo empresário
CREATE TABLE due_date_changes (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  installment_id BIGINT NOT NULL REFERENCES installments,
  old_due DATE NOT NULL,
  new_due DATE NOT NULL CHECK (new_due <> old_due),
  penalize BOOLEAN NOT NULL DEFAULT true,
  user_id BIGINT NOT NULL REFERENCES users,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX due_changes_installment ON due_date_changes (installment_id);
