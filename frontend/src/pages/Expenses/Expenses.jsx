import { useEffect, useState } from 'react';
import { Coins, Plus, Receipt, Search, Star, TrendingUp, Undo2, Wallet } from 'lucide-react';
import { api } from '../../services/api.js';
import { useSend } from '../../hooks/useSend.js';
import Delta from '../../components/Delta.jsx';
import Modal from '../../components/Modal.jsx';
import PageHero from '../../components/PageHero.jsx';
import Pager from '../../components/Pager.jsx';
import Stat from '../../components/Stat.jsx';
import { Method, Place, brl } from '../../components/MoneyFields.jsx';
import { iconFor, toneFor } from '../../components/category.js';

const CLASSES = { BUSINESS: 'Loja', PERSONAL: 'Pessoal' };
const PRESETS = [['month', 'Este mês'], ['last', 'Mês passado'], ['3m', 'Últimos 3 meses'], ['12m', 'Últimos 12 meses'], ['custom', 'Escolher datas']];
const iso = (d) => d.toLocaleDateString('en-CA');
function range(preset) {
  const now = new Date(); const y = now.getFullYear(); const m = now.getMonth();
  if (preset === 'last') return [iso(new Date(y, m - 1, 1)), iso(new Date(y, m, 0))];
  if (preset === '3m') return [iso(new Date(y, m - 2, 1)), iso(now)];
  if (preset === '12m') return [iso(new Date(y, m - 11, 1)), iso(now)];
  return [iso(new Date(y, m, 1)), iso(now)];
}

export default function Expenses() {
  const [options, setOptions] = useState({ categories: [], methods: [] });
  const [data, setData] = useState({ rows: [], count: 0, page_size: 10, summary: null });
  const [preset, setPreset] = useState('3m');
  const [[from, to], setDates] = useState(() => range('3m'));
  const [category, setCategory] = useState('');
  const [kindFilter, setKindFilter] = useState('');
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [page, setPage] = useState(1);
  const [kind, setKind] = useState('BUSINESS');
  const [reversing, setReversing] = useState(null);
  const [modal, setModal] = useState(null); // 'expense' ou 'category'

  const loadOptions = () => api('/expenses/options').then(setOptions);
  const load = () => {
    if (!from || !to) return Promise.resolve();
    const params = new URLSearchParams({ from, to, page });
    if (category) params.set('category_id', category);
    if (kindFilter) params.set('classification', kindFilter);
    if (term) params.set('q', term);
    return api(`/expenses?${params}`).then((d) => { setData(d); setError(''); });
  };
  const { send, submit, error, setError, busy } = useSend(async () => { await load(); await loadOptions(); });
  const fail = (e) => setError(e.message);

  useEffect(() => { loadOptions().catch(fail); }, []);
  useEffect(() => { const t = setTimeout(() => { setTerm(search.trim()); setPage(1); }, 250); return () => clearTimeout(t); }, [search]);
  useEffect(() => { load().catch(fail); }, [from, to, category, kindFilter, term, page]);

  const pick = (value) => { setPreset(value); setPage(1); if (value !== 'custom') setDates(range(value)); };
  const clear = () => { setPreset('3m'); setDates(range('3m')); setCategory(''); setKindFilter(''); setSearch(''); setPage(1); };
  const close = () => setModal(null);
  const s = data.summary;

  async function reverse(event) {
    event.preventDefault();
    if (await send(`/expenses/${reversing.id}/reverse`, { reason: new FormData(event.target).get('reason') })) setReversing(null);
  }

  return (
    <>
      <PageHero icon={Wallet} title="Gastos" subtitle="Despesas variáveis, que poderiam ser evitadas. Água, energia, fatura e financiamento ficam em Contas.">
        <button type="button" onClick={() => setModal('category')}>Nova categoria</button>
        <button onClick={() => setModal('expense')}><Plus size={16} aria-hidden="true" /> Novo gasto</button>
      </PageHero>
      {error && <p role="alert">{error}</p>}

      <div className="filters">
        <label className="search"><span className="sr">Buscar em gastos</span>
          <Search size={18} aria-hidden="true" /><input type="search" placeholder="Buscar em gastos…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <label>Período
          <select value={preset} onChange={(e) => pick(e.target.value)}>{PRESETS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </label>
        {preset === 'custom' && (
          <>
            <label>De<input type="date" value={from} onChange={(e) => { setDates([e.target.value, to]); setPage(1); }} /></label>
            <label>Até<input type="date" value={to} onChange={(e) => { setDates([from, e.target.value]); setPage(1); }} /></label>
          </>
        )}
        <label>Categoria
          <select value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }}>
            <option value="">Todas</option>
            {options.categories.map((c) => <option key={c.id} value={c.id}>{c.name} ({CLASSES[c.classification]})</option>)}
          </select>
        </label>
        <label>De quem é
          <select value={kindFilter} onChange={(e) => { setKindFilter(e.target.value); setPage(1); }}>
            <option value="">Todos</option>{Object.entries(CLASSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <button type="button" className="clear" onClick={clear}>Limpar filtros</button>
      </div>

      {s && (
        <div className="stats">
          <Stat icon={Wallet} tone="teal" label="Total de gastos" value={brl(s.total)} foot={<Delta now={Number(s.total)} before={Number(s.previous_total)} goodWhenUp={false} />} />
          <Stat icon={TrendingUp} tone="blue" label="Média mensal" value={brl(s.average_month)} foot="Total dividido pelos meses do período" />
          <Stat icon={Star} tone="violet" label="Maior gasto" value={s.biggest ? brl(s.biggest.amount) : brl(0)} foot={s.biggest ? `${s.biggest.description}, ${s.biggest.category}` : 'Nenhum no período'} />
          <Stat icon={Coins} tone="amber" label="Lançamentos" value={s.count} foot="Gastos registrados no período" />
        </div>
      )}

      <section className="table-card">
        <h2><Receipt size={18} aria-hidden="true" /> Seus gastos</h2>
        <div className="scroll flush">
          <table>
            <thead><tr><th>Descrição</th><th>Categoria</th><th>Valor</th><th>Data</th><th>Ações</th></tr></thead>
            <tbody>
              {data.rows.map((g) => {
                const Icon = iconFor(g.category);
                const tone = toneFor(g.category);
                const done = g.status === 'REVERSED';
                return (
                  <tr key={g.id} className={done ? 'reversed' : undefined}>
                    <td>
                      <span className="desc">
                        <span className={`dash-icon sm ${tone}`}><Icon size={16} aria-hidden="true" /></span>
                        <span><strong>{g.description}</strong><small>{CLASSES[g.classification]}</small></span>
                      </span>
                    </td>
                    <td><span className={`cat ${tone}`}>{g.category}</span></td>
                    <td className="num">{brl(g.amount)}</td>
                    <td>{new Date(g.paid_at).toLocaleDateString('pt-BR')}</td>
                    <td className="actions">{done ? <span className="badge cancelled">Estornado</span> : <button type="button" onClick={() => setReversing(g)}><Undo2 size={14} aria-hidden="true" /> Estornar</button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!data.rows.length && <div className="empty"><strong>Nenhum gasto encontrado</strong><span>Ajuste os filtros ou registre um novo gasto.</span></div>}
        {data.count > 0 && <Pager page={page} count={data.count} size={data.page_size} shown={data.rows.length} noun="gastos" onPage={setPage} />}
      </section>

      {reversing && (
        <Modal title="Estornar gasto" onClose={() => setReversing(null)}>
          {error && <p role="alert">{error}</p>}
          <p>{reversing.description}, {brl(reversing.amount)}. O valor volta para o caixa.</p>
          <form onSubmit={reverse}>
            <label>Motivo do estorno<input name="reason" required maxLength="150" /></label>
            <div className="form-actions"><button disabled={busy}>Confirmar estorno</button><button type="button" onClick={() => setReversing(null)}>Voltar</button></div>
          </form>
        </Modal>
      )}
      {modal === 'expense' && (
        <Modal title="Novo gasto" onClose={close}>
          {error && <p role="alert">{error}</p>}
          <form onSubmit={submit('/expenses', undefined, close)}>
            <label>Descrição<input name="description" required maxLength="190" /></label>
            <label>De quem é<select name="classification" value={kind} onChange={(e) => setKind(e.target.value)}>{Object.entries(CLASSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>Categoria<select name="category_id">{options.categories.filter((c) => c.classification === kind).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            <label>Valor<input name="amount" inputMode="decimal" required /></label>
            <Method methods={options.methods} />
            <Place />
            <div className="form-actions"><button disabled={busy}>Registrar gasto</button><button type="button" onClick={close}>Cancelar</button></div>
          </form>
        </Modal>
      )}
      {modal === 'category' && (
        <Modal title="Nova categoria" onClose={close}>
          {error && <p role="alert">{error}</p>}
          <form onSubmit={submit('/expenses/categories', undefined, close)}>
            <label>De quem é<select name="classification" value={kind} onChange={(e) => setKind(e.target.value)}>{Object.entries(CLASSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>Nome<input name="name" required maxLength="60" /></label>
            <div className="form-actions"><button disabled={busy}>Criar categoria</button><button type="button" onClick={close}>Cancelar</button></div>
          </form>
        </Modal>
      )}
    </>
  );
}
