import { useEffect, useState } from 'react';
import { api } from '../../services/api.js';
import { asPage } from '../../services/list.js';
import { useSend } from '../../hooks/useSend.js';
import useDebounced from '../../hooks/useDebounced.js';
import { Method, Place, brl } from '../../components/MoneyFields.jsx';
import { Boxes, FileText, Package, Plus, Receipt, Truck, Wallet } from 'lucide-react';
import FiltersBar, { range } from '../../components/FiltersBar.jsx';
import Modal from '../../components/Modal.jsx';
import PageHero from '../../components/PageHero.jsx';
import Pager from '../../components/Pager.jsx';
import Stat from '../../components/Stat.jsx';
import SearchSelect from '../../components/SearchSelect.jsx';
import { opt, pairs } from '../../components/options.js';
import { today } from '../../utils/dates.js';

const STATUS = { DRAFT: 'Rascunho', CONFIRMED: 'Confirmada', CANCELLED: 'Cancelada' };
const emptyItem = () => ({ product_id: '', quantity: 1, unit_cost: '' });
const emptyForm = () => ({ id: null, supplier_id: '', purchase_date: today(), items: [emptyItem()] });

export default function Purchases({ onNavigate }) {
  const [options, setOptions] = useState({ suppliers: [], products: [], methods: [] });
  const [data, setData] = useState({ rows: [], count: 0, page_size: 10 });
  const [dashboard, setDashboard] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [selected, setSelected] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [mode, setMode] = useState('CASH');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [supplier, setSupplier] = useState('');
  const [preset, setPreset] = useState('3m');
  const [[from, to], setDates] = useState(() => range('3m'));
  const [page, setPage] = useState(1);
  const term = useDebounced(search.trim().toLowerCase());

  const load = () => {
    const params = new URLSearchParams({ page });
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (status) params.set('status', status);
    if (supplier) params.set('supplier_id', supplier);
    if (term) params.set('q', term);
    return api(`/purchases?${params}`).then((list) => { setData(asPage(list)); setError(''); });
  };
  const { send, error, setError, busy } = useSend(load);
  const fail = (e) => setError(e.message);
  useEffect(() => { load().catch(fail); }, [from, to, status, supplier, term, page]);
  useEffect(() => {
    Promise.all([api('/purchases/options'), api('/accounts/options')])
      .then(([a, b]) => setOptions({ ...a, methods: b.methods })).catch(fail);
  }, []);
  useEffect(() => {
    if (!from || !to) return;
    api(`/dashboard?from=${from}&to=${to}`).then(setDashboard).catch(() => setDashboard(null));
  }, [from, to]);
  useEffect(() => { setPage(1); }, [term, status, supplier, from, to]);

  const goods = (dashboard?.spending ?? []).filter((s) => s.kind === 'GOODS').reduce((sum, s) => sum + Number(s.total), 0);
  const average = data.rows.length ? data.rows.reduce((sum, r) => sum + Number(r.total_amount ?? 0), 0) / data.rows.length : 0;

  const setItem = (index, change) => setForm({ ...form, items: form.items.map((item, i) => (i === index ? { ...item, ...change } : item)) });

  async function save(event) {
    event.preventDefault();
    const { id, ...body } = form;
    if (await send(id ? `/purchases/${id}` : '/purchases', body)) { setForm(emptyForm()); setFormOpen(false); }
  }
  async function edit(row) {
    try {
      setForm({ id: row.id, supplier_id: row.supplier_id, purchase_date: row.purchase_date, items: await api(`/purchases/${row.id}`) });
      setFormOpen(true);
      setSelected(null);
    } catch (e) { fail(e); }
  }
  async function finish(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.target));
    if (await send(`/purchases/${selected.row.id}/${selected.action}`, body)) close();
  }
  const close = () => { setSelected(null); setForm(emptyForm()); };

  const pick = (value) => { setPreset(value); setPage(1); if (value !== 'custom') setDates(range(value)); };
  const clear = () => { setPreset('3m'); setDates(range('3m')); setSearch(''); setStatus(''); setSupplier(''); setPage(1); };

  return (
    <>
      <PageHero icon={Boxes} tone="violet" title="Mercadorias" subtitle="Entradas de estoque e as contas a pagar que cada compra gera.">
        <button onClick={() => { setForm(emptyForm()); setFormOpen(true); }}><Plus size={16} aria-hidden="true" /> Nova compra</button>
      </PageHero>
      {error && <p role="alert">{error}</p>}

      <FiltersBar search={search} onSearch={setSearch} placeholder="Buscar nota ou fornecedor…" srLabel="Buscar em mercadorias"
        preset={preset} onPreset={pick} dates={[from, to]} onDates={setDates} onClear={clear}>
        <label>Fornecedor
          <SearchSelect value={supplier} onChange={(e) => setSupplier(e.target.value)}
            placeholder="Todos" clearLabel="Todos" searchPlaceholder="Buscar fornecedor…"
            options={opt(options.suppliers)} />
        </label>
        <label>Situação
          <SearchSelect value={status} onChange={(e) => setStatus(e.target.value)}
            placeholder="Todas" clearLabel="Todas" options={pairs(STATUS)} />
        </label>
      </FiltersBar>

      <div className="stats">
        <Stat icon={Package} tone="violet" label="Comprado no período" value={brl(goods)} foot="Mercadorias que entraram na loja" />
        <Stat icon={Receipt} tone="green" label="Notas confirmadas" value={data.rows.filter((r) => r.status === 'CONFIRMED').length} foot="Compras efetivadas nesta página" />
        <Stat icon={Wallet} tone="amber" label="Contas em aberto" value={brl(dashboard?.accounts?.open ?? 0)} foot="Inclui compras a prazo" />
        <Stat icon={Truck} tone="teal" label="Ticket médio" value={brl(average)} foot="Por nota nesta lista" />
      </div>

      <section className="table-card">
        <h2><FileText size={18} aria-hidden="true" /> Notas de mercadorias</h2>
        <div className="scroll flush">
          <table>
            <thead><tr><th>Nº</th><th>Fornecedor</th><th>Data</th><th>Total</th><th>Situação</th><th>Ações</th></tr></thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.id}</td>
                  <td><span className="desc"><span className="dash-icon sm violet"><Truck size={16} aria-hidden="true" /></span><strong>{r.supplier}</strong></span></td>
                  <td>{String(r.purchase_date ?? '').split('-').reverse().join('/')}</td>
                  <td className="num">{brl(r.total_amount)}</td>
                  <td><span className={`badge ${r.status.toLowerCase()}`}>{STATUS[r.status]}</span></td>
                  <td className="actions">
                    {r.status === 'DRAFT' && <button onClick={() => edit(r)}>Editar</button>}
                    {r.status === 'DRAFT' && <button onClick={() => setSelected({ row: r, action: 'confirm' })}>Confirmar</button>}
                    {r.status !== 'CANCELLED' && <button onClick={() => setSelected({ row: r, action: 'cancel' })}>Cancelar</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!data.rows.length && <div className="empty"><strong>Nenhuma nota encontrada</strong><span>Ajuste os filtros ou registre uma nova compra.</span></div>}
        {data.count > 0 && <Pager page={page} count={data.count} size={data.page_size} shown={data.rows.length} noun="notas" onPage={setPage} />}
      </section>

      <section className="card">
        <h2><FileText size={18} aria-hidden="true" /> Antes de cancelar</h2>
        <p className="note">Se a compra foi a prazo, estorne as contas dela em Contas antes de cancelar a nota. O cancelamento é bloqueado enquanto houver pagamento ativo.</p>
        {onNavigate && <button type="button" onClick={() => onNavigate('accounts')}>Ir para Contas</button>}
      </section>

      {selected && (
        <Modal title={`${selected.action === 'confirm' ? 'Confirmar' : 'Cancelar'} compra nº ${selected.row.id}`} onClose={() => setSelected(null)}>
          {error && <p role="alert">{error}</p>}
          <form key={selected.row.id + selected.action} onSubmit={finish}>
            {selected.action === 'cancel' ? <label>Motivo<input name="reason" required maxLength="150" /></label> : (
              <>
                <label>Pagamento
                  <SearchSelect name="mode" value={mode} onChange={(e) => setMode(e.target.value)}
                    options={pairs({ CASH: 'À vista (sai do caixa agora)', TERM: 'A prazo ou parcelado' })} />
                </label>
                {mode === 'CASH' ? <><Method methods={options.methods} /><Place /></> : (
                  <>
                    <label>Primeiro vencimento<input name="due_date" type="date" required /></label>
                    <label>Número de parcelas<input name="installments" type="number" min="1" max="360" defaultValue="1" required /></label>
                  </>
                )}
              </>
            )}
            <button disabled={busy}>Concluir</button>
            <button type="button" onClick={close}>Voltar</button>
          </form>
        </Modal>
      )}

      {formOpen && (
        <Modal title={form.id ? `Editar rascunho nº ${form.id}` : 'Nova compra'} onClose={() => { setFormOpen(false); setForm(emptyForm()); }}>
          {error && <p role="alert">{error}</p>}
          <form onSubmit={save}>
            <label>Fornecedor
              <SearchSelect name="supplier_id" required value={form.supplier_id}
                onChange={(e) => setForm({ ...form, supplier_id: e.target.value })}
                placeholder="Escolha o fornecedor" searchPlaceholder="Buscar fornecedor…"
                options={opt(options.suppliers, 'name', 'document')} />
            </label>
            <label>Data<input type="date" required value={form.purchase_date} onChange={(e) => setForm({ ...form, purchase_date: e.target.value })} /></label>
            {form.items.map((item, i) => (
              <fieldset key={i}>
                <legend>Item {i + 1}</legend>
                <label>Produto
                  <SearchSelect name="product_id" required value={item.product_id}
                    onChange={(e) => setItem(i, { product_id: e.target.value, unit_cost: options.products.find((p) => p.id === e.target.value)?.cost_price ?? '' })}
                    placeholder="Escolha o produto" searchPlaceholder="Buscar produto…"
                    options={opt(options.products, (p) => `${p.name} (custo ${brl(p.cost_price)})`, 'name')} />
                </label>
                <label>Peças<input type="number" min="1" required value={item.quantity} onChange={(e) => setItem(i, { quantity: e.target.value })} /></label>
                <label>Custo por peça<input inputMode="decimal" required value={item.unit_cost} onChange={(e) => setItem(i, { unit_cost: e.target.value })} /></label>
                {form.items.length > 1 && <button type="button" onClick={() => setForm({ ...form, items: form.items.filter((_, n) => n !== i) })}>Remover item</button>}
              </fieldset>
            ))}
            <button type="button" onClick={() => setForm({ ...form, items: [...form.items, emptyItem()] })}>Adicionar item</button>
            <button disabled={busy}>Salvar rascunho</button>
          </form>
        </Modal>
      )}
    </>
  );
}
