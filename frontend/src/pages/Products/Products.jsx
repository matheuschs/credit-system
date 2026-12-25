import { useEffect, useState } from 'react';
import { Boxes, Package, PackageCheck, Plus, Search, Wallet } from 'lucide-react';
import { api } from '../../services/api.js';
import Field from '../../components/Field.jsx';
import Modal from '../../components/Modal.jsx';
import PageHero from '../../components/PageHero.jsx';
import Pager from '../../components/Pager.jsx';
import Stat from '../../components/Stat.jsx';
import StockPanel from '../../components/StockPanel.jsx';
import { brl } from '../../components/MoneyFields.jsx';
import { toneFor } from '../../components/category.js';
import SearchSelect from '../../components/SearchSelect.jsx';
import { pairs } from '../../components/options.js';

const LOW = 3;

function StockChip({ qty }) {
  if (qty < 0) return <span className="stock-chip out">A repor: {Math.abs(qty)}</span>;
  if (qty === 0) return <span className="stock-chip out">Sem estoque</span>;
  if (qty <= LOW) return <span className="stock-chip low">Pouco: {qty}</span>;
  return <span className="stock-chip ok">{qty} em estoque</span>;
}

export default function Products({ me }) {
  const admin = me.role === 'ADMIN';
  const [data, setData] = useState({ rows: [], count: 0, page_size: 10 });
  const [summary, setSummary] = useState(null);
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [status, setStatus] = useState('active');
  const [stock, setStock] = useState('all');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);
  const [stockOf, setStockOf] = useState(null);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    const params = new URLSearchParams({ status, stock, page });
    if (term) params.set('q', term);
    await Promise.all([api(`/products/list?${params}`).then(setData), api('/products/summary').then(setSummary)]);
    setError('');
  }
  useEffect(() => { const t = setTimeout(() => { setTerm(search.trim()); setPage(1); }, 250); return () => clearTimeout(t); }, [search]);
  useEffect(() => { load().catch((e) => setError(e.message)); }, [status, stock, term, page]);

  const closeForm = () => { setCreating(false); setEditing(null); setFormError(''); };
  async function send(path, method, body, onError = setError) {
    setBusy(true);
    onError('');
    try { await api(path, { method, body }); await load(); return true; } catch (e) { onError(e.message); return false; } finally { setBusy(false); }
  }
  async function submit(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.target));
    if (await send(editing ? `/products/${editing.id}` : '/products', editing ? 'PATCH' : 'POST', body, setFormError)) closeForm();
  }
  const pick = (value) => { setStock(value); setPage(1); };
  const s = summary;
  const chips = s && [['all', 'Todos', s.active_count], ['out', 'Sem estoque', s.out_count], ['low', 'Pouco estoque', s.low_count], ['ok', 'Com estoque', s.ok_count]];

  return (
    <>
      <PageHero icon={Package} tone="teal" title="Produtos" subtitle="Preços, custo e estoque do que você vende. Veja o que precisa repor.">
        {admin && <button onClick={() => setCreating(true)}><Plus size={16} aria-hidden="true" /> Novo produto</button>}
      </PageHero>
      {error && <p role="alert">{error}</p>}

      {s && (
        <div className="stats">
          <Stat icon={Package} tone="teal" label="Produtos ativos" value={s.active_count} foot={s.inactive_count ? `${s.inactive_count} inativos` : 'Nenhum inativo'} />
          <Stat icon={Boxes} tone="blue" label="Peças em estoque" value={s.units} foot="Soma dos produtos ativos" />
          {admin && <Stat icon={Wallet} tone="violet" label="Valor do estoque" value={brl(s.cost_value)} foot={`Ao preço de custo. Vendendo tudo: ${brl(s.sale_value)}`} />}
        </div>
      )}

      <div className="filters">
        <label className="search"><span className="sr">Buscar produtos</span>
          <Search size={18} aria-hidden="true" /><input type="search" placeholder="Buscar por nome ou código…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <label>Situação
          <SearchSelect value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}
            options={pairs({ active: 'Ativos', inactive: 'Inativos', all: 'Todos' })} />
        </label>
      </div>
      {chips && (
        <div className="seg wide-seg" role="group" aria-label="Filtrar por estoque">
          {chips.map(([key, label, n]) => <button key={key} type="button" aria-pressed={stock === key} onClick={() => pick(key)}>{label} <span className="count">{n}</span></button>)}
        </div>
      )}

      <section className="table-card">
        <h2><PackageCheck size={18} aria-hidden="true" /> Seus produtos</h2>
        <div className="scroll flush">
          <table>
            <thead><tr><th>Produto</th><th>Preço de venda</th>{admin && <th>Custo e margem</th>}<th>Estoque</th><th>Situação</th>{admin && <th>Ações</th>}</tr></thead>
            <tbody>
              {data.rows.map((p) => {
                const tone = toneFor(p.name);
                const margin = admin && Number(p.sale_price) > 0 ? Math.round(((p.sale_price - p.cost_price) / p.sale_price) * 100) : null;
                return (
                  <tr key={p.id} className={p.active ? undefined : 'reversed'}>
                    <td>
                      <span className="desc nowrap">
                        <span className={`dash-icon sm ${tone}`}><Package size={16} aria-hidden="true" /></span>
                        <span><strong>{p.name}</strong><small>{p.code ? `Código ${p.code}` : 'Sem código'}</small></span>
                      </span>
                    </td>
                    <td className="num">{brl(p.sale_price)}</td>
                    {admin && <td><span className="num">{brl(p.cost_price)}</span>{margin !== null && <small className={`block margin${margin < 0 ? ' neg' : ''}`}>Margem {margin}%</small>}</td>}
                    <td><StockChip qty={p.stock_quantity} /></td>
                    <td><span className={`badge ${p.active ? 'confirmed' : 'cancelled'}`}>{p.active ? 'Ativo' : 'Inativo'}</span></td>
                    {admin && (
                      <td className="actions">
                        <button type="button" onClick={() => setEditing(p)}>Editar</button>
                        <button type="button" onClick={() => setStockOf(p)}>Estoque</button>
                        <button type="button" disabled={busy} onClick={() => send(`/products/${p.id}`, 'PATCH', { active: !p.active })}>{p.active ? 'Inativar' : 'Reativar'}</button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!data.rows.length && (
          <div className="empty">
            <strong>Nenhum produto encontrado</strong>
            <span>{admin ? 'Ajuste os filtros ou cadastre um novo produto.' : 'Ajuste os filtros da busca.'}</span>
          </div>
        )}
        {data.count > 0 && <Pager page={page} count={data.count} size={data.page_size} shown={data.rows.length} noun="produtos" onPage={setPage} />}
      </section>

      {stockOf && (
        <Modal title={`Estoque de ${stockOf.name}`} onClose={() => setStockOf(null)}>
          <StockPanel key={stockOf.id} product={stockOf} onDone={() => load()} onClose={() => setStockOf(null)} />
        </Modal>
      )}
      {(creating || editing) && (
        <Modal title={editing ? `Editar ${editing.name}` : 'Novo produto'} onClose={closeForm}>
          {formError && <p role="alert">{formError}</p>}
          <form key={editing?.id ?? 'new'} onSubmit={submit}>
            <Field name="name" label="Nome" required value={editing?.name} />
            <Field name="code" label="Código" value={editing?.code} />
            <Field name="description" label="Descrição" value={editing?.description} />
            <Field name="cost_price" label="Preço de custo" required value={editing?.cost_price} />
            <Field name="sale_price" label="Preço de venda" required value={editing?.sale_price} />
            {!editing && <Field name="initial_quantity" label="Estoque inicial (peças)" type="number" />}
            <div className="form-actions"><button disabled={busy}>Salvar produto</button><button type="button" onClick={closeForm}>Cancelar</button></div>
          </form>
        </Modal>
      )}
    </>
  );
}
