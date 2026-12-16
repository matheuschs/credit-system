import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { api } from '../../services/api.js';
import Field from '../../components/Field.jsx';
import Modal from '../../components/Modal.jsx';
import PageHead from '../../components/PageHead.jsx';
import StockPanel from '../../components/StockPanel.jsx';
import { pages } from './config.js';

export default function Records({ kind, me }) {
  const { title, newLabel, columns, fields, adminWrites } = pages[kind];
  const admin = me.role === 'ADMIN';
  const canWrite = admin || !adminWrites;
  const [rows, setRows] = useState([]);
  const [search, setSearch] = useState('');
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
    api(`/${kind}?q=${encodeURIComponent(search)}&page=${page}`)
      .then((data) => current && setRows(data))
      .catch((e) => current && setError(e.message));
    return () => { current = false; };
  }, [kind, search, page, version]);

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

  return (
    <>
      <PageHead title={title}>
        {canWrite && <button onClick={() => setCreating(true)}><Plus size={16} aria-hidden="true" /> {newLabel}</button>}
      </PageHead>
      {error && <p role="alert">{error}</p>}
      <input aria-label="Buscar" placeholder="Buscar" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
      <div className="scroll">
        <table>
          <thead><tr>{columns.map(([, label]) => <th key={label}>{label}</th>)}<th>Ações</th></tr></thead>
          <tbody>
            {rows.map((row) => (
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
      {!rows.length && <p>Nenhum registro nesta busca.</p>}
      {page > 1 && <button onClick={() => setPage(page - 1)}>Página anterior</button>}
      {rows.length === 50 && <button onClick={() => setPage(page + 1)}>Próxima página</button>}

      {stock && (
        <Modal title={`Estoque de ${stock.name}`} onClose={() => setStock(null)}>
          <StockPanel key={stock.id} product={stock} onDone={reload} onClose={() => setStock(null)} />
        </Modal>
      )}
      {(creating || editing) && (
        <Modal title={editing ? `Editar ${editing[columns[0][0]] ?? editing[columns[1][0]]}` : newLabel} onClose={closeForm}>
          {formError && <p role="alert">{formError}</p>}
          <form key={editing?.id ?? 'new'} onSubmit={submit}>
            {fields.map(([name, label, required]) => <Field key={name} name={name} label={label} required={required} value={editing?.[name]} />)}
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
