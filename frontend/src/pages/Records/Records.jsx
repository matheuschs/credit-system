import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Package, PauseCircle, Plus, Truck, UserRound } from 'lucide-react';
import { api } from '../../services/api.js';
import { asPage } from '../../services/list.js';
import SearchSelect from '../../components/SearchSelect.jsx';
import { pairs } from '../../components/options.js';
import Field from '../../components/Field.jsx';
import FiltersBar from '../../components/FiltersBar.jsx';
import Modal from '../../components/Modal.jsx';
import PageHero from '../../components/PageHero.jsx';
import Pager from '../../components/Pager.jsx';
import Stat from '../../components/Stat.jsx';
import StockPanel from '../../components/StockPanel.jsx';
import useDebounced from '../../hooks/useDebounced.js';
import { pages } from './config.js';

const ICONS = { customers: UserRound, suppliers: Truck, products: Package };
const SUBTITLES = {
  customers: 'Cadastro das pessoas que compram na loja. Ative ou inative conforme a necessidade.',
  suppliers: 'Cadastro de quem fornece as mercadorias da loja.',
  products: 'Cadastro dos produtos vendidos, com preços e estoque.',
};

export default function Records({ kind, me }) {
  const { title, newLabel, columns, fields, adminWrites } = pages[kind];
  const Icon = ICONS[kind] ?? UserRound;
  const admin = me.role === 'ADMIN';
  const canWrite = admin || !adminWrites;
  const [rows, setRows] = useState([]);
  const [count, setCount] = useState(0);
  const [search, setSearch] = useState('');
  const term = useDebounced(search.trim());
  const [situation, setSituation] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);
  const [stock, setStock] = useState(null);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((v) => v + 1);
  const closeForm = () => { setCreating(false); setEditing(null); setFormError(''); };

  useEffect(() => {
    let current = true; // ignora respostas de buscas antigas
    api(`/${kind}?q=${encodeURIComponent(term)}&page=${page}`)
      .then((res) => {
        if (!current) return;
        const data = asPage(res, 50);
        setRows(data.rows);
        setCount(data.count);
        setError('');
      })
      .catch((e) => current && setError(e.message));
    return () => { current = false; };
  }, [kind, term, page, version]);
  useEffect(() => { setPage(1); }, [term, situation, kind]);

  async function send(path, method, body, onError = setError) {
    setBusy(true);
    onError('');
    try {
      await api(path, { method, body });
      reload();
      return true;
    } catch (e) {
      onError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.target));
    if (await send(editing ? `/${kind}/${editing.id}` : `/${kind}`, editing ? 'PATCH' : 'POST', body, setFormError)) closeForm();
  }

  const visible = useMemo(() => rows.filter((row) => !situation
    || (situation === 'active' ? row.active : !row.active)), [rows, situation]);
  const active = rows.filter((r) => r.active).length;
  const inactive = rows.length - active;
  const noun = kind === 'customers' ? 'clientes' : kind === 'suppliers' ? 'fornecedores' : 'produtos';
  const clear = () => { setSearch(''); setSituation(''); setPage(1); };

  return (
    <>
      <PageHero icon={Icon} title={title} subtitle={SUBTITLES[kind]}>
        {canWrite && <button onClick={() => setCreating(true)}><Plus size={16} aria-hidden="true" /> {newLabel}</button>}
      </PageHero>
      {error && <p role="alert">{error}</p>}

      <div className="stats">
        <Stat icon={Icon} tone="teal" label="Registros na lista" value={rows.length} foot="Carregados nesta consulta" />
        <Stat icon={CheckCircle2} tone="green" label="Ativos" value={active} foot="Disponíveis para uso" />
        <Stat icon={PauseCircle} tone="amber" label="Inativos" value={inactive} foot="Não aparecem nas escolhas" />
      </div>

      <FiltersBar search={search} onSearch={setSearch} placeholder={`Buscar ${noun}…`} srLabel={`Buscar em ${title}`} onClear={clear}>
        <label>Situação
          <SearchSelect value={situation} onChange={(e) => setSituation(e.target.value)}
            placeholder="Todos" clearLabel="Todos" options={pairs({ active: 'Ativos', inactive: 'Inativos' })} />
        </label>
      </FiltersBar>

      <section className="table-card">
        <h2><Icon size={18} aria-hidden="true" /> {title}</h2>
        <div className="scroll flush">
          <table>
            <thead><tr>{columns.map(([, label]) => <th key={label}>{label}</th>)}<th>Ações</th></tr></thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.id}>
                  {columns.map(([key, , format]) => <td key={key}>{format ? format(row[key]) : row[key]}</td>)}
                  <td className="actions">
                    {canWrite && <button onClick={() => setEditing(row)}>Editar</button>}
                    {admin && <button onClick={() => send(`/${kind}/${row.id}`, 'PATCH', { active: !row.active })}>{row.active ? 'Inativar' : 'Reativar'}</button>}
                    {admin && kind === 'products' && <button onClick={() => setStock(row)}>Estoque</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!visible.length && <div className="empty"><strong>Nenhum registro nesta busca</strong><span>Ajuste os filtros ou cadastre um novo.</span></div>}
        {count > 0 && <Pager page={page} count={count} size={50} shown={visible.length} noun={noun} onPage={setPage} />}
      </section>

      {stock && (
        <Modal title={`Estoque de ${stock.name}`} onClose={() => setStock(null)}>
          <StockPanel key={stock.id} product={stock} onDone={reload} onClose={() => setStock(null)} />
        </Modal>
      )}
      {(creating || editing) && (
        <Modal title={editing ? `Editar ${editing[columns[0][0]] ?? editing[columns[1][0]]}` : newLabel} onClose={closeForm}>
          {formError && <p role="alert">{formError}</p>}
          <form key={editing?.id ?? 'new'} onSubmit={submit}>
            {fields.map(([name, label, required]) => (
              <Field key={name} name={name} label={label} required={required} value={editing?.[name]}
                disabled={!admin && kind === 'customers' && name === 'cpf'} />
            ))}
            {kind === 'products' && !editing && <Field name="initial_quantity" label="Estoque inicial (peças)" type="number" />}
            <div className="form-actions">
              <button disabled={busy}>Salvar</button>
              <button type="button" onClick={closeForm}>Cancelar</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
