import SearchSelect from './SearchSelect.jsx';
import { opt, pairs } from './options.js';

export const places = { DRAWER: 'Dinheiro na loja', BANK: 'Banco' };
export const brl = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const Place = ({ name = 'money_location', value, onChange }) => (
  <label>Local do dinheiro
    <SearchSelect name={name} value={value} onChange={onChange} options={pairs(places)} />
  </label>
);
export const Method = ({ methods, name = 'payment_method_id', value, onChange }) => (
  <label>Forma de pagamento
    <SearchSelect name={name} value={value} onChange={onChange} searchPlaceholder="Buscar forma de pagamento…"
      options={opt((methods ?? []).filter((m) => m.code !== 'CREDIT_CARD'))} />
  </label>
);
