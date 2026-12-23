export const places = { DRAWER: 'Dinheiro na loja', BANK: 'Banco' };
export const brl = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const Place = () => (
  <label>Local do dinheiro
    <select name="money_location">{Object.entries(places).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
  </label>
);
export const Method = ({ methods }) => (
  <label>Forma de pagamento
    <select name="payment_method_id">
      {methods.filter((m) => m.code !== 'CREDIT_CARD').map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
    </select>
  </label>
);
