import { useEffect, useState } from 'react';
import { api } from '../../services/api.js';
import { brl } from '../../components/MoneyFields.jsx';

const KINDS = { EXPENSE: 'Gastos', ACCOUNT: 'Contas pagas', GOODS: 'Mercadorias pagas' };
const CLASSES = { BUSINESS: 'loja', PERSONAL: 'pessoal' };
const today = () => new Date().toLocaleDateString('en-CA');

const Group = ({ title, items }) => (
  <section className="card">
    <h2>{title}</h2>
    <dl>{items.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{brl(value)}</dd></div>)}</dl>
  </section>
);

export default function Dashboard() {
  const [from, setFrom] = useState(() => `${today().slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    setError('');
    setData(null);
    if (from && to) {
      api(`/dashboard?from=${from}&to=${to}`)
        .then((d) => current && setData(d))
        .catch((e) => current && setError(e.message));
    }
    return () => { current = false; };
  }, [from, to]);

  return (
    <>
      <h1>Painel</h1>
      <div className="period">
        <label>De<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>Até<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p>{from && to ? 'Carregando…' : 'Escolha as duas datas.'}</p>}
      {data && (
        <>
          <Group title="No período" items={[['Faturamento (valores recebidos)', data.received], ['Vendido no período (ainda não é faturamento)', data.revenue]]} />
          <section className="card">
            <h2>Saídas no período</h2>
            {!data.spending.length && <p>Nenhuma saída registrada.</p>}
            <dl>{data.spending.map((s) => <div key={s.kind + s.classification}><dt>{KINDS[s.kind]} ({CLASSES[s.classification]})</dt><dd>{brl(s.total)}</dd></div>)}</dl>
          </section>
          <Group title="Dinheiro hoje" items={[['Saldo do caixa', data.cash_balance], ['Cartão a receber', data.card_pending]]} />
          <Group title="Crediário" items={[['Em aberto', data.credit.open], ['Atrasado', data.credit.overdue]]} />
          <Group title="Contas a pagar" items={[['Atrasadas', data.accounts.overdue], ['Vencem em 30 dias', data.accounts.next_30_days], ['Total em aberto', data.accounts.open]]} />
          <section className="card">
            <h2>Pouco estoque</h2>
            {!data.low_stock.length && <p>Nenhum produto com 3 peças ou menos.</p>}
            <ul>{data.low_stock.map((p) => <li key={p.id}>{p.name}: {p.stock_quantity}{p.stock_quantity < 0 && ' (a repor)'}</li>)}</ul>
          </section>
        </>
      )}
    </>
  );
}
