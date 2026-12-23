import { useEffect, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Banknote, CreditCard, Landmark, Plus, Receipt, Wallet } from 'lucide-react';
import { api } from '../../services/api.js';
import { useSend } from '../../hooks/useSend.js';
import useDebounced from '../../hooks/useDebounced.js';
import FiltersBar, { range } from '../../components/FiltersBar.jsx';
import Modal from '../../components/Modal.jsx';
import PageHero from '../../components/PageHero.jsx';
import Pager from '../../components/Pager.jsx';
import Stat from '../../components/Stat.jsx';
import { Method, Place, brl, places } from '../../components/MoneyFields.jsx';
import { dateTimeBR } from '../../utils/dates.js';

const SOURCE = { MANUAL: 'Manual', PAYMENT: 'Recebimento', OPENING: 'Abertura', EXPENSE: 'Gasto', ACCOUNT_PAYMENT: 'Conta paga' };

export default function Cash() {
  const [data, setData] = useState({ balances: [], history: [], count: 0, page_size: 10 });
  const [dashboard, setDashboard] = useState(null);
  const [methods, setMethods] = useState([]);
  const [reversing, setReversing] = useState(null);
  const [manual, setManual] = useState(false);
  const [opening, setOpening] = useState(false);
  const [search, setSearch] = useState('');
  const [place, setPlace] = useState('');
  const [direction, setDirection] = useState('');
  const [source, setSource] = useState('');
  const [preset, setPreset] = useState('3m');
  const [[from, to], setDates] = useState(() => range('3m'));
  const [page, setPage] = useState(1);
  const term = useDebounced(search.trim().toLowerCase());

  const load = () => {
    const params = new URLSearchParams({ page });
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (term) params.set('q', term);
    if (place) params.set('place', place);
    if (direction) params.set('direction', direction);
    if (source) params.set('source', source);
    return api(`/cash?${params}`).then((res) => {
      const history = Array.isArray(res?.history) ? res.history : [];
      setData({ ...res, history, count: Number.isFinite(res?.count) ? res.count : history.length, page_size: res?.page_size ?? 10 });
      setError('');
    });
  };
  const { submit, send, error, setError, busy } = useSend(load);
  useEffect(() => {
    load().catch((e) => setError(e.message));
    api('/accounts/options').then((o) => setMethods(o.methods)).catch((e) => setError(e.message));
  }, [from, to, term, place, direction, source, page]);
  useEffect(() => {
    if (!from || !to) return;
    api(`/dashboard?from=${from}&to=${to}`).then(setDashboard).catch(() => setDashboard(null));
  }, [from, to]);
  useEffect(() => { setPage(1); }, [term, place, direction, source, from, to]);

  const balanceOf = (location) => data.balances.find((b) => b.money_location === location)?.balance ?? 0;
  const total = data.balances.reduce((sum, b) => sum + cents(b.balance), 0) / 100;
  const pending = data.balances.filter((b) => !b.opened);
  const incoming = data.history.filter((t) => t.direction === 'IN').reduce((sum, t) => sum + cents(t.amount), 0) / 100;
  const outgoing = data.history.filter((t) => t.direction === 'OUT').reduce((sum, t) => sum + cents(t.amount), 0) / 100;

  function cents(v) { return Math.round(Number(String(v ?? '').replace(',', '.')) * 100) || 0; }

  async function reverse(event) {
    event.preventDefault();
    if (await send(`/cash/${reversing}/reverse`, { reason: new FormData(event.target).get('reason') })) setReversing(null);
  }
  const pick = (value) => { setPreset(value); setPage(1); if (value !== 'custom') setDates(range(value)); };
  const clear = () => { setPreset('3m'); setDates(range('3m')); setSearch(''); setPlace(''); setDirection(''); setSource(''); setPage(1); };

  return (
    <>
      <PageHero icon={Wallet} tone="blue" title="Caixa" subtitle={`Saldo total ${brl(total)}. Abertura, lançamentos manuais e estornos por local.`}>
        {pending.length > 0 && <button onClick={() => setOpening(true)}>Saldo inicial</button>}
        <button onClick={() => setManual(true)}><Plus size={16} aria-hidden="true" /> Lançamento manual</button>
      </PageHero>
      {total < 0 && <p role="alert">O saldo está negativo. Confira os lançamentos.</p>}
      {error && <p role="alert">{error}</p>}

      <div className="stats">
        <Stat icon={Wallet} tone="blue" label="Saldo total" value={brl(total)} foot="Dinheiro + banco" />
        <Stat icon={Banknote} tone="green" label={places.DRAWER} value={brl(balanceOf('DRAWER'))} foot="Disponível na loja" />
        <Stat icon={Landmark} tone="teal" label={places.BANK} value={brl(balanceOf('BANK'))} foot="Saldo em conta" />
        <Stat icon={CreditCard} tone="amber" label="Cartão a receber" value={brl(dashboard?.card_pending ?? 0)} foot="Pagamentos pendentes" />
      </div>

      <FiltersBar search={search} onSearch={setSearch} placeholder="Buscar lançamento…" srLabel="Buscar em caixa"
        preset={preset} onPreset={pick} dates={[from, to]} onDates={setDates} onClear={clear}>
        <label>Local
          <select value={place} onChange={(e) => setPlace(e.target.value)}>
            <option value="">Todos</option>{Object.entries(places).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label>Direção
          <select value={direction} onChange={(e) => setDirection(e.target.value)}>
            <option value="">Todas</option><option value="IN">Entradas</option><option value="OUT">Saídas</option>
          </select>
        </label>
        <label>Origem
          <select value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">Todas</option>{Object.entries(SOURCE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
      </FiltersBar>

      <section className="table-card">
        <h2><Receipt size={18} aria-hidden="true" /> Lançamentos</h2>
        <div className="scroll flush">
          <table>
            <thead><tr><th>Data</th><th>Descrição</th><th>Local</th><th>Origem</th><th>Valor</th><th>Ações</th></tr></thead>
            <tbody>
              {data.history.map((t) => (
                <tr key={t.id} className={t.reversed ? 'reversed' : undefined}>
                  <td>{dateTimeBR(t.occurred_at)}</td>
                  <td><span className="desc"><span className={`dash-icon sm ${t.direction === 'IN' ? 'green' : 'red'}`}>
                    {t.direction === 'IN' ? <ArrowUpRight size={16} aria-hidden="true" /> : <ArrowDownRight size={16} aria-hidden="true" />}
                  </span><strong>{t.description}</strong></span></td>
                  <td>{places[t.money_location] ?? t.money_location}</td>
                  <td><span className="badge">{SOURCE[t.source_type] ?? t.source_type}</span></td>
                  <td className={`num ${t.direction === 'IN' ? '' : 'late-value'}`}>{t.direction === 'IN' ? '+' : '−'} {brl(t.amount)}</td>
                  <td className="actions">
                    {t.source_type === 'MANUAL' && !t.reversal_of_id && !t.reversed && <button onClick={() => setReversing(t.id)}>Estornar</button>}
                    {t.reversed && <span className="badge cancelled">Estornado</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!data.history.length && <div className="empty"><strong>Nenhum lançamento encontrado</strong><span>Ajuste os filtros ou registre um lançamento manual.</span></div>}
        {data.count > 0 && <Pager page={page} count={data.count} size={data.page_size} shown={data.history.length} noun="lançamentos" onPage={setPage} />}
      </section>
      {data.history.length > 0 && <p className="note">Entradas: {brl(incoming)} · Saídas: {brl(outgoing)} nesta página.</p>}

      {opening && (
        <Modal title="Saldo inicial" onClose={() => setOpening(false)}>
          {error && <p role="alert">{error}</p>}
          <p>Quanto havia em cada local quando você começou a usar o sistema. Só pode ser informado uma vez.</p>
          {pending.map((b) => (
            <form key={b.money_location} onSubmit={submit('/cash/opening', undefined, () => setOpening(false))}>
              <input type="hidden" name="money_location" value={b.money_location} />
              <label>{places[b.money_location]}<input name="amount" inputMode="decimal" required /></label>
              <button disabled={busy}>Salvar saldo inicial</button>
            </form>
          ))}
        </Modal>
      )}
      {manual && (
        <Modal title="Lançamento manual" onClose={() => setManual(false)}>
          {error && <p role="alert">{error}</p>}
          <p>Para entradas e retiradas avulsas. Contas são pagas na tela Contas.</p>
          <form onSubmit={submit('/cash/manual', undefined, () => setManual(false))}>
            <label>Tipo<select name="direction"><option value="IN">Entrada</option><option value="OUT">Saída</option></select></label>
            <label>Valor<input name="amount" inputMode="decimal" required /></label>
            <label>Descrição<input name="description" required maxLength="200" /></label>
            <Place />
            <Method methods={methods} />
            <div className="form-actions"><button disabled={busy}>Lançar</button><button type="button" onClick={() => setManual(false)}>Cancelar</button></div>
          </form>
        </Modal>
      )}
      {reversing && (
        <Modal title="Estornar lançamento" onClose={() => setReversing(null)}>
          {error && <p role="alert">{error}</p>}
          <form onSubmit={reverse}>
            <label>Motivo do estorno<input name="reason" required maxLength="150" /></label>
            <div className="form-actions"><button disabled={busy}>Confirmar estorno</button><button type="button" onClick={() => setReversing(null)}>Voltar</button></div>
          </form>
        </Modal>
      )}
    </>
  );
}
