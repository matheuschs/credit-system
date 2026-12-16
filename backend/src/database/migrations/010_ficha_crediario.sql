-- ficha de crediário: venda avulsa (sem itens do estoque) e descrição livre do objeto
ALTER TABLE sales ADD description VARCHAR(200), ADD manual BOOLEAN NOT NULL DEFAULT false;
