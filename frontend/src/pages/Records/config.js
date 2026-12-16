const brl = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

// [campo, rótulo, obrigatório]
export const pages = {
  customers: {
    title: 'Clientes', newLabel: 'Novo cliente', adminWrites: false,
    columns: [['full_name', 'Nome'], ['cpf', 'CPF'], ['phone', 'Telefone']],
    fields: [['full_name', 'Nome completo', true], ['cpf', 'CPF', true], ['phone', 'Telefone'], ['street', 'Rua'],
      ['street_number', 'Número'], ['district', 'Bairro'], ['city', 'Cidade']],
  },
  products: {
    title: 'Produtos', newLabel: 'Novo produto', adminWrites: true,
    columns: [['code', 'Código'], ['name', 'Nome'], ['sale_price', 'Preço', brl], ['stock_quantity', 'Estoque']],
    fields: [['code', 'Código'], ['name', 'Nome', true], ['description', 'Descrição'], ['cost_price', 'Preço de custo', true],
      ['sale_price', 'Preço de venda', true]],
  },
  suppliers: {
    title: 'Fornecedores', newLabel: 'Novo fornecedor', adminWrites: true,
    columns: [['name', 'Nome'], ['document', 'CNPJ ou CPF'], ['phone', 'Telefone']],
    fields: [['name', 'Nome', true], ['document', 'CNPJ ou CPF'], ['phone', 'Telefone'], ['notes', 'Observações']],
  },
};
