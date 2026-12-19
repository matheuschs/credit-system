import { useEffect, useState } from 'react';
import { ArrowDownRight, ArrowRight, ArrowUpRight, Boxes, CalendarClock, CreditCard, Fuel, FileText, HandCoins, Receipt, TrendingUp, TriangleAlert, Wallet } from 'lucide-react';
import { api } from '../../services/api.js';
import { brl } from '../../components/MoneyFields.jsx';
import LineChart from '../../components/LineChart.jsx';
import ScoreRing from '../../components/ScoreRing.jsx';

const iso = (d) => d.toLocaleDateString('en-CA');
function range(preset) {
  const now = new Date(); const y = now.getFullYear(); const m = now.getMonth();
  if (preset === 'last') return [iso(new Date(y, m - 1, 1)), iso(new Date(y, m, 0))];
  if (preset === '3m') return [iso(new Date(y, m - 2, 1)), iso(now)];
  if (preset === '12m') return [iso(new Date(y, m - 11, 1)), iso(now)];
  return [iso(new Date(y, m, 1)), iso(now)];
}
const PRESETS = [['month', 'Este mês'], ['last', 'Mês passado'], ['3m', 'Últimos 3 meses'], ['12m', 'Últimos 12 meses'], ['custom', 'Escolher datas']];
const LINES = [
  { key: 'received', label: 'Faturamento', color: 'var(--s1)' },
  { key: 'expenses', label: 'Gastos', color: 'var(--s2)' },
  { key: 'accounts', label: 'Contas pagas', color: 'var(--s3)' },
  { key: 'goods', label: 'Mercadorias', color: 'var(--s4)' },
];

// só vira botão quando existe uma tela para onde levar
function Tile({ icon: Icon, tone, label, value, foot, onClick }) {
  const body = (
    <>
      <span className={`dash-icon ${tone}`}><Icon size={22} aria-hidden="true" /></span>
      <span className="dash-text">
        <span className="dash-label">{label}</span>
        <strong className="dash-value">{value}</strong>
        {foot && <span className="dash-foot">{foot}</span>}
      </span>
    </>
  );
  return onClick ? <button className="tile" onClick={onClick}>{body}</button> : <div className="tile static">{body}</div>;
}

function Delta({ now, before, goodWhenUp }) {
  if (!(before > 0)) return <span className="delta">Sem dados no período anterior</span>;
  const pct = Math.round(((now - before) / before) * 100);
  const up = pct >= 0;
  const good = up === goodWhenUp;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return <span className={`delta ${good ? 'good' : 'bad'}`}><Icon size={14} aria-hidden="true" /> {up ? '+' : ''}{pct}% em relação ao período anterior</span>;
}

export default function Dashboard({ onNavigate }) {
  const [preset, setPreset] = useState('month');
  const [[from, to], setDates] = useState(() => range('month'));
  const [data, setData] = useState(null);
  const [series, setSeries] = useState([]);
  const [months, setMonths] = useState(12);
  const [order, setOrder] = useState('worst');
  const [error, setError] = useState('');
  const go = (tab) => () => onNavigate(tab);

  useEffect(() => {
    api('/dashboard/series?months=12').then(setSeries).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    let current = true;
    setData(null);
    if (from && to) {
      api(`/dashboard?from=${from}&to=${to}`).then((d) => current && setData(d)).catch((e) => current && setError(e.message));
    }
    return () => { current = false; };
  }, [from, to]);

  const pick = (value) => { setPreset(value); if (value !== 'custom') setDates(range(value)); };
  const total = (kind, cls) => (data ? data.spending.filter((s) => s.kind === kind && (!cls || s.classification === cls)).reduce((sum, s) => sum + Number(s.total), 0) : 0);
  const expenses = total('EXPENSE');
  const ranked = data ? [...data.ranking].sort((a, b) => (order === 'worst'
    ? a.score - b.score || Number(b.overdue) - Number(a.overdue)
    : b.score - a.score || Number(a.overdue) - Number(b.overdue))).slice(0, 3) : [];

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Painel</h1>
          <p className="note">Resumo financeiro do seu negócio</p>
        </div>
        <div className="head-actions period">
          <label>Período
            <select value={preset} onChange={(e) => pick(e.target.value)}>{PRESETS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </label>
          {preset === 'custom' && (
            <>
              <label>De<input type="date" value={from} onChange={(e) => setDates([e.target.value, to])} /></label>
              <label>Até<input type="date" value={to} onChange={(e) => setDates([from, e.target.value])} /></label>
            </>
          )}
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p>{from && to ? 'Carregando…' : 'Escolha as duas datas.'}</p>}

      {data && (
        <>
          <div className="kpis">
            <Tile icon={Wallet} tone="teal" label="Saldo disponível" value={brl(data.cash_balance)} foot="Dinheiro e banco" onClick={go('cash')} />
            <Tile icon={TrendingUp} tone="green" label="Faturamento" value={brl(data.received)}
              foot={<Delta now={Number(data.received)} before={Number(data.prev_received)} goodWhenUp />} />
            <Tile icon={Receipt} tone="amber" label="Gastos" value={brl(expenses)}
              foot={<Delta now={expenses} before={Number(data.prev_expenses)} goodWhenUp={false} />} onClick={go('expenses')} />
            <Tile icon={CalendarClock} tone="blue" label="A receber no período" value={brl(data.receivable)}
              foot={`Parcelas que vencem no período. Previsto: ${brl(data.scheduled)}`} onClick={go('credit')} />
            <Tile icon={CreditCard} tone="teal" label="Cartão a receber" value={brl(data.card_pending)} foot="Aguardando a operadora" onClick={go('sales')} />
            <Tile icon={HandCoins} tone="violet" label="Crediário" value={brl(data.credit.open)}
              foot={Number(data.credit.overdue) > 0 ? <span className="delta bad">Atrasado: {brl(data.credit.overdue)}</span> : 'Todas as parcelas em aberto'} onClick={go('credit')} />
          </div>

          <div className="dash-grid">
            <section className="panel">
              <div className="panel-head">
                <h2><TrendingUp size={18} aria-hidden="true" /> Evolução financeira</h2>
                <div className="seg" role="group" aria-label="Quantidade de meses">
                  {[12, 6, 3].map((n) => <button key={n} type="button" aria-pressed={months === n} onClick={() => setMonths(n)}>{n} meses</button>)}
                </div>
              </div>
              <LineChart rows={series.slice(-months)} lines={LINES} title={`Evolução financeira dos últimos ${months} meses`} />
            </section>
            <div className="side">
              <Tile icon={Receipt} tone="amber" label="Gastos pessoais" value={brl(total('EXPENSE', 'PERSONAL'))} onClick={go('expenses')} />
              <Tile icon={Receipt} tone="teal" label="Gastos da loja" value={brl(total('EXPENSE', 'BUSINESS'))} onClick={go('expenses')} />
              <Tile icon={Fuel} tone="amber" label="Gasolina" value={brl(data.gasoline)} foot="Já incluída nos gastos" onClick={go('expenses')} />
              <Tile icon={FileText} tone="blue" label="Contas pagas" value={brl(total('ACCOUNT'))} onClick={go('accounts')} />
              <Tile icon={Boxes} tone="violet" label="Mercadorias" value={brl(total('GOODS'))} onClick={go('purchases')} />
            </div>
          </div>

          <div className="dash-bottom">
            <button className="tile wide" onClick={go('accounts')}>
              <span className="wide-title"><span className="dash-icon blue"><FileText size={20} aria-hidden="true" /></span> Contas a pagar</span>
              <span className="pair">
                <span><strong className="dash-value">{brl(data.accounts.open)}</strong><span className="dash-foot">Total em aberto</span></span>
                <span><strong className="dash-value">{brl(data.accounts.next_30_days)}</strong><span className="dash-foot">Vencem em 30 dias</span></span>
              </span>
              {Number(data.accounts.overdue) > 0 && <span className="delta bad">Atrasadas: {brl(data.accounts.overdue)}</span>}
              <span className="more">Ver todas as contas <ArrowRight size={16} aria-hidden="true" /></span>
            </button>

            <button className="tile wide" onClick={go('credit')}>
              <span className="wide-title"><span className="dash-icon red"><TriangleAlert size={20} aria-hidden="true" /></span> Inadimplência</span>
              <span className="pair">
                <span><strong className="dash-value late-value">{brl(data.credit.overdue)}</strong><span className="dash-foot">Em parcelas atrasadas</span></span>
                <span><strong className="dash-value">{data.credit.overdue_count}</strong><span className="dash-foot">{data.credit.overdue_count === 1 ? 'parcela' : 'parcelas'}</span></span>
              </span>
              <span className="more">Ver detalhes <ArrowRight size={16} aria-hidden="true" /></span>
            </button>

            <section className="tile wide static">
              <span className="wide-title between">
                <span className="wide-title"><span className="dash-icon amber"><TrendingUp size={20} aria-hidden="true" /></span> {order === 'worst' ? 'Piores' : 'Melhores'} clientes</span>
                <span className="seg" role="group" aria-label="Ordem dos clientes">
                  <button type="button" aria-pressed={order === 'worst'} onClick={() => setOrder('worst')}>Piores</button>
                  <button type="button" aria-pressed={order === 'best'} onClick={() => setOrder('best')}>Melhores</button>
                </span>
              </span>
              {!ranked.length && <span className="dash-foot">Nenhum cliente com score ainda. O score começa quando o cliente paga a primeira parcela.</span>}
              <ul className="worst">
                {ranked.map((c) => (
                  <li key={c.id}>
                    <ScoreRing size={36} score={c.score} band={c.band} />
                    <span className="worst-name">{c.full_name}</span>
                    {Number(c.overdue) > 0 ? <span className="late">Atrasado {brl(c.overdue)}</span> : <span className="ontime">Em dia</span>}
                  </li>
                ))}
              </ul>
              <button type="button" className="link" onClick={go('credit')}>Ver crediário <ArrowRight size={16} aria-hidden="true" /></button>
            </section>
          </div>

          <section className="panel">
            <h2>Pouco estoque</h2>
            {!data.low_stock.length && <p className="note">Nenhum produto com 3 peças ou menos.</p>}
            <ul className="stock">{data.low_stock.map((p) => <li key={p.id}>{p.name}: {p.stock_quantity}{p.stock_quantity < 0 && ' (a repor)'}</li>)}</ul>
          </section>
        </>
      )}
    </>
  );
}
