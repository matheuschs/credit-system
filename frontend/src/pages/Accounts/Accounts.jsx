import { Fragment, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CalendarClock, CheckCircle2, ChevronDown, ChevronRight, FileText, Plus, Search, Wallet } from 'lucide-react';
import { api } from '../../services/api.js';
import { useSend } from '../../hooks/useSend.js';
import Modal from '../../components/Modal.jsx';
import PageHero from '../../components/PageHero.jsx';
import Pager from '../../components/Pager.jsx';
import Stat from '../../components/Stat.jsx';
import SearchSelect from '../../components/SearchSelect.jsx';
import { opt, pairs } from '../../components/options.js';
import { Method, Place, brl } from '../../components/MoneyFields.jsx';
import { iconFor, toneFor } from '../../components/category.js';

const CLASSES = { BUSINESS: 'Loja', PERSONAL: 'Pessoal' };
const show = (d) => d.split('-').reverse().join('/');
const situation = (balance, overdue) => (Number(balance) === 0 ? ['confirmed', 'Paga'] : overdue ? ['cancelled', 'Atrasada'] : ['', 'A vencer']);

function Status({ balance, overdue }) {
  const [cls, label] = situation(balance, overdue);
  return <span className={`badge ${cls}`}>{label}</span>;
}

export default function Accounts() {
  const [options, setOptions] = useState({ categories: [], methods: [], suppliers: [] });
  const [data, setData] = useState({ rows: [], count: 0, page_size: 10 });
  const [summary, setSummary] = useState(null);
  const [filter, setFilter] = useState('open');
  const [category, setCategory] = useState('');
  const [kindFilter, setKindFilter] = useState('');
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState({}); // chave da conta -> parcelas
  const [open, setOpen] = useState(null); // conta aberta no popup
  const [detail, setDetail] = useState(null);
  const [payments, setPayments] = useState([]);
  const [creating, setCreating] = useState(false);
  const [kind, setKind] = useState('BUSINESS');
  const [reason, setReason] = useState('');
  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;

  async function reloadAll() {
    const params = new URLSearchParams({ filter, page });
    if (category) params.set('category_id', category);
    if (kindFilter) params.set('classification', kindFilter);
    if (term) params.set('q', term);
    const tasks = [
      api(`/accounts?${params}`).then(setData),
      api('/accounts/summary').then(setSummary),
      api('/accounts/options').then(setOptions),
      ...Object.keys(expandedRef.current).map((key) => api(`/accounts/series/${key}`).then((rows) => setExpanded((e) => (key in e ? { ...e, [key]: rows } : e)))),
    ];
    if (open) tasks.push(api(`/accounts/${open.id}`).then(setDetail), api(`/accounts/${open.id}/payments`).then(setPayments));
    await Promise.all(tasks);
    setError('');
  }
  const { submit, send, error, setError, busy } = useSend(reloadAll);
  const fail = (e) => setError(e.message);

  useEffect(() => { const t = setTimeout(() => { setTerm(search.trim()); setPage(1); }, 250); return () => clearTimeout(t); }, [search]);
  useEffect(() => { reloadAll().catch(fail); }, [filter, category, kindFilter, term, page]);
  useEffect(() => {
    setDetail(null); setPayments([]); setReason('');
    if (open) { api(`/accounts/${open.id}`).then(setDetail).catch(fail); api(`/accounts/${open.id}/payments`).then(setPayments).catch(fail); }
  }, [open?.id]);

  async function toggle(key) {
    if (key in expanded) { setExpanded(({ [key]: _, ...rest }) => rest); return; }
    setExpanded((e) => ({ ...e, [key]: [] }));
    try { const rows = await api(`/accounts/series/${key}`); setExpanded((e) => (key in e ? { ...e, [key]: rows } : e)); } catch (e) { fail(e); }
  }
  const clear = () => { setFilter('open'); setCategory(''); setKindFilter(''); setSearch(''); setPage(1); };
  const change = (setter) => (e) => { setter(e.target.value); setPage(1); };

  return (
    <>
      <PageHero icon={FileText} tone="blue" title="Contas" subtitle="Água, energia, fatura, financiamento e o que for comprado a prazo. Acompanhe, pague e estorne.">
        <button onClick={() => setCreating(true)}><Plus size={16} aria-hidden="true" /> Nova conta</button>
      </PageHero>
      {error && <p role="alert">{error}</p>}

      {summary && (
        <div className="stats">
          <Stat icon={Wallet} tone="teal" label="Total em aberto" value={brl(summary.open)} foot="Tudo que ainda falta pagar" />
          <Stat icon={AlertTriangle} tone="red" label="Atrasadas" value={brl(summary.overdue)} foot={summary.overdue_count === 1 ? '1 conta ou parcela' : `${summary.overdue_count} contas ou parcelas`} />
          <Stat icon={CalendarClock} tone="amber" label="Vencem em 30 dias" value={brl(summary.next_30_days)} foot="A partir de hoje" />
          <Stat icon={CheckCircle2} tone="green" label="Pagas neste mês" value={brl(summary.paid_month)} foot="Já saiu do caixa" />
        </div>
      )}

      <div className="filters">
        <label className="search"><span className="sr">Buscar em contas</span>
          <Search size={18} aria-hidden="true" /><input type="search" placeholder="Buscar em contas…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <label>Situação
          <SearchSelect value={filter} onChange={(e) => change(setFilter)(e)}
            options={pairs({ open: 'A pagar', paid: 'Pagas', all: 'Todas' })} />
        </label>
        <label>Categoria
          <SearchSelect value={category} onChange={(e) => change(setCategory)(e)}
            placeholder="Todas" clearLabel="Todas" searchPlaceholder="Buscar categoria…"
            options={opt(options.categories, (c) => `${c.name} (${CLASSES[c.classification]})`, 'name')} />
        </label>
        <label>De quem é
          <SearchSelect value={kindFilter} onChange={(e) => change(setKindFilter)(e)}
            placeholder="Todos" clearLabel="Todos" options={pairs(CLASSES)} />
        </label>
        <button type="button" className="clear" onClick={clear}>Limpar filtros</button>
      </div>

      <section className="table-card">
        <h2><FileText size={18} aria-hidden="true" /> Suas contas</h2>
        <div className="scroll flush">
          <table>
            <thead><tr><th>Descrição</th><th>Categoria</th><th>Valor</th><th>Vencimento</th><th>Situação</th><th>Ações</th></tr></thead>
            <tbody>
              {data.rows.map((a) => {
                const Icon = iconFor(a.category);
                const tone = toneFor(a.category);
                const split = a.parts > 1; // só contas parceladas expandem
                const isOpen = a.key in expanded;
                return (
                  <Fragment key={a.key}>
                    <tr className={split ? 'expandable' : undefined} onClick={split ? () => toggle(a.key) : undefined}>
                      <td>
                        <span className="desc">
                          <span className={`dash-icon sm ${tone}`}><Icon size={16} aria-hidden="true" /></span>
                          <span>
                            <strong>{a.description}</strong>
                            <small>{CLASSES[a.classification]}{a.supplier ? `, ${a.supplier}` : ''}</small>
                          </span>
                          {split && (
                            <button type="button" className="expander" aria-expanded={isOpen} onClick={(e) => { e.stopPropagation(); toggle(a.key); }}>
                              {isOpen ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
                              {a.paid_parts} de {a.parts} pagas
                            </button>
                          )}
                        </span>
                      </td>
                      <td><span className={`cat ${tone}`}>{a.category}</span></td>
                      <td className="num">{brl(a.amount)}</td>
                      <td>
                        {show(a.due_date)}
                        {split && <small className="block">Parcela {a.installment_number} de {a.parts}</small>}
                      </td>
                      <td><Status balance={a.balance} overdue={a.is_overdue} /></td>
                      <td className="actions"><button type="button" onClick={(e) => { e.stopPropagation(); setOpen({ id: a.id, title: a.description }); }}>Abrir</button></td>
                    </tr>
                    {split && isOpen && (
                      <tr className="subrow">
                        <td colSpan="6">
                          <table className="sub">
                            <thead><tr><th>Parcela</th><th>Vencimento</th><th>Valor</th><th>Saldo</th><th>Situação</th><th>Ações</th></tr></thead>
                            <tbody>
                              {expanded[a.key].map((p) => (
                                <tr key={p.id}>
                                  <td>{p.number} de {a.parts}</td>
                                  <td>{show(p.due_date)}</td>
                                  <td className="num">{brl(p.amount)}</td>
                                  <td className="num">{brl(p.balance)}</td>
                                  <td><Status balance={p.balance} overdue={p.is_overdue} /></td>
                                  <td className="actions"><button type="button" onClick={() => setOpen({ id: p.id, title: `${a.description} (${p.number}/${a.parts})` })}>Abrir</button></td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        {!data.rows.length && <div className="empty"><strong>Nenhuma conta nesta lista</strong><span>Ajuste os filtros ou cadastre uma nova conta.</span></div>}
        {data.count > 0 && <Pager page={page} count={data.count} size={data.page_size} shown={data.rows.length} noun="contas" onPage={setPage} />}
      </section>

      {open && (
        <Modal title={open.title} onClose={() => setOpen(null)}>
          {error && <p role="alert">{error}</p>}
          {detail && (
            <>
              <p>
                Vence em {show(detail.due_date)}. Valor {brl(detail.amount)}, saldo <strong>{brl(detail.balance)}</strong>.
                {detail.installment_total > 1 && ` Parcela ${detail.installment_number} de ${detail.installment_total}.`}
              </p>
              {detail.status === 'ACTIVE' && Number(detail.balance) > 0 && (
                <>
                  <form key={detail.id + detail.balance} onSubmit={submit(`/accounts/${open.id}/payments`)}>
                    <label>Valor a pagar<input name="amount" inputMode="decimal" defaultValue={detail.balance} required /></label>
                    <Method methods={options.methods} />
                    <Place />
                    <div className="form-actions"><button disabled={busy}>Pagar</button></div>
                  </form>
                  <p><button type="button" disabled={busy} onClick={async () => { if (await send(`/accounts/${open.id}/cancel`, {})) setOpen(null); }}>Cancelar esta conta</button></p>
                </>
              )}
            </>
          )}
          {payments.length > 0 && <label>Motivo (para estornar)<input value={reason} maxLength="150" onChange={(e) => setReason(e.target.value)} /></label>}
          <ul>
            {payments.map((p) => (
              <li key={p.id}>
                {new Date(p.paid_at).toLocaleString('pt-BR')}: {brl(p.amount)}
                {p.status === 'REVERSED' ? ' (estornado)' : <button type="button" disabled={busy || !reason.trim()} onClick={() => send(`/accounts/payments/${p.id}/reverse`, { reason })}>Estornar</button>}
              </li>
            ))}
          </ul>
        </Modal>
      )}
      {creating && (
        <Modal title="Nova conta" onClose={() => setCreating(false)}>
          {error && <p role="alert">{error}</p>}
          <form onSubmit={submit('/accounts', undefined, () => setCreating(false))}>
            <label>Descrição<input name="description" required maxLength="190" /></label>
            <label>De quem é<SearchSelect name="classification" value={kind} onChange={(e) => setKind(e.target.value)} options={pairs(CLASSES)} /></label>
            <label>Categoria<SearchSelect name="category_id" required searchPlaceholder="Buscar categoria…"
              options={opt(options.categories.filter((c) => c.classification === kind))} /></label>
            <label>Fornecedor (opcional)<SearchSelect name="supplier_id" placeholder="Nenhum" clearLabel="Nenhum"
              searchPlaceholder="Buscar fornecedor…" options={opt(options.suppliers)} /></label>
            <label>Valor de cada parcela<input name="amount" inputMode="decimal" required /></label>
            <label>Primeiro vencimento<input name="due_date" type="date" required /></label>
            <label>Número de parcelas mensais<input name="installments" type="number" min="1" max="360" defaultValue="1" required /></label>
            <div className="form-actions"><button disabled={busy}>Salvar conta</button><button type="button" onClick={() => setCreating(false)}>Cancelar</button></div>
          </form>
        </Modal>
      )}
    </>
  );
}
