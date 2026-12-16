-- vendas podem deixar o saldo negativo (produto vendido antes de chegar)
DO $$ DECLARE c record; BEGIN
  FOR c IN SELECT conrelid::regclass AS t, conname FROM pg_constraint
    WHERE contype = 'c' AND ((conrelid = 'products'::regclass AND pg_get_constraintdef(oid) LIKE '%stock_quantity >= 0%')
      OR (conrelid = 'stock_movements'::regclass AND pg_get_constraintdef(oid) LIKE '%balance_after >= 0%'))
  LOOP EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', c.t, c.conname); END LOOP;
END $$;
