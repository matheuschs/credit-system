import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { api } from '../../services/api.js';
import Modal from '../../components/Modal.jsx';
import PageHead from '../../components/PageHead.jsx';
import SearchSelect from '../../components/SearchSelect.jsx';
import { pairs } from '../../components/options.js';

export default function Users({ me }) {
  const [users, setUsers] = useState([]);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => api('/users').then((d) => { setUsers(d); setError(''); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  const closeForm = () => { setCreating(false); setEditing(null); setFormError(''); };

  async function save(path, method, body, onError = setError) {
    setBusy(true);
    onError('');
    try {
      await api(path, { method, body });
      await load();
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
    if (editing && !body.password) delete body.password; // em branco mantém a senha
    if (await save(editing ? `/users/${editing.id}` : '/users', editing ? 'PATCH' : 'POST', body, setFormError)) closeForm();
  }

  return (
    <>
      <PageHead title="Usuários"><button onClick={() => setCreating(true)}><Plus size={16} aria-hidden="true" /> Novo usuário</button></PageHead>
      {error && <p role="alert">{error}</p>}
      <div className="scroll">
        <table>
          <thead><tr><th>Nome</th><th>E-mail</th><th>Perfil</th><th>Acesso</th><th>Ações</th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.name}</td>
                <td>{u.email}</td>
                <td>{u.role === 'ADMIN' ? 'Empresário' : 'Funcionário'}</td>
                <td><span className={`badge ${u.active ? 'confirmed' : 'cancelled'}`}>{u.active ? 'Liberado' : 'Bloqueado'}</span></td>
                <td className="actions">
                  <button onClick={() => setEditing(u)}>Editar</button>
                  {u.id !== me.id && <button onClick={() => save(`/users/${u.id}`, 'PATCH', { active: !u.active })}>{u.active ? 'Bloquear' : 'Liberar'}</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {(creating || editing) && (
        <Modal title={editing ? `Editar ${editing.name}` : 'Novo usuário'} onClose={closeForm}>
          {formError && <p role="alert">{formError}</p>}
          <form key={editing?.id ?? 'new'} onSubmit={submit}>
            <label>Nome<input name="name" required maxLength="120" defaultValue={editing?.name} /></label>
            <label>E-mail<input name="email" type="email" required defaultValue={editing?.email} /></label>
            <label>{editing ? 'Nova senha (em branco mantém a atual)' : 'Senha inicial'}
              <input name="password" type="password" minLength="12" autoComplete="new-password" required={!editing} />
            </label>
            <label>Perfil
              <SearchSelect name="role" defaultValue={editing?.role ?? 'OPERATOR'}
                options={pairs({ OPERATOR: 'Funcionário', ADMIN: 'Empresário' })} />
            </label>
            <div className="form-actions">
              <button disabled={busy}>{editing ? 'Salvar alterações' : 'Cadastrar usuário'}</button>
              <button type="button" onClick={closeForm}>Cancelar</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
