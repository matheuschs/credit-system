import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { api } from '../../services/api.js';
import { useSend } from '../../hooks/useSend.js';
import Modal from '../../components/Modal.jsx';
import PageHead from '../../components/PageHead.jsx';
import { Method, Place, brl } from '../../components/MoneyFields.jsx';

export default function Accounts() {
  const [options, setOptions] = useState({ categories: [], methods: [], suppliers: [] });
  const [rows, setRows] = useState([]);
  const [filter, setFilter] = useState('open');
  const [open, setOpen] = useState(null);
  const [creating, setCreating] = useState(false);
  const [payments, setPayments] = useState([]);
  const [kind, setKind] = useState('BUSINESS');
  const [reason, setReason] = useState('');

  const loadOptions = () => api('/accounts/options').then(setOptions);
  async function load() {
    setRows(await api(`/accounts?filter=${filter}`));
    if (open) setPayments(await api(`/accounts/${open.id}/payments`));
  }
  const { submit, send, error, setError, busy } = useSend(async () => { await load(); await loadOptions(); });
  const fail = (e) => setError(e.message);
  useEffect(() => { loadOptions().catch(fail); }, []);
  useEffect(() => { load().catch(fail); }, [filter, open]);

  const row = open && rows.find((r) => r.id === open.id);

  return (
    <>
      <PageHead title="Contas"><button onClick={() => setCreating(true)}><Plus size={16} aria-hidden="true" /> Nova conta</button></PageHead>
      {error && <p role="alert">{error}</p>}
      <label>Mostrar
        <select value={filter} onChange={(e) => { setFilter(e.target.value); setOpen(null); }}>
          <option value="open">A pagar</option><option value="paid">Pagas</option>
        </select>
      </label>
      <div className="scroll">
        <table>
          <thead><tr><th>Conta</th><th>Vencimento</th><th>Saldo</th><th>Ações</th></tr></thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id}>
                <td>{a.description} ({a.classification === 'PERSONAL' ? 'pessoal' : 'loja'}{a.supplier ? `, ${a.supplier}` : ''})</td>
                <td>{a.due_date.split('-').reverse().join('/')}{a.is_overdue && <strong> Atrasada</strong>}</td>
                <td>{brl(a.balance)} de {brl(a.amount)}</td>
                <td className="actions"><button onClick={() => setOpen(a)}>Abrir</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <p>Nenhuma conta nesta lista.</p>}

      {open && (
        <Modal title={open.description} onClose={() => setOpen(null)}>
          {error && <p role="alert">{error}</p>}
          {row && Number(row.balance) > 0 && (
            <>
              <form key={row.id + row.balance} onSubmit={submit(`/accounts/${open.id}/payments`)}>
                <label>Valor a pagar<input name="amount" inputMode="decimal" defaultValue={row.balance} required /></label>
                <Method methods={options.methods} />
                <Place />
                <div className="form-actions"><button disabled={busy}>Pagar</button></div>
              </form>
              <p><button disabled={busy} onClick={async () => { if (await send(`/accounts/${open.id}/cancel`, {})) setOpen(null); }}>Cancelar esta conta</button></p>
            </>
          )}
          {payments.length > 0 && <label>Motivo (para estornar)<input value={reason} maxLength="150" onChange={(e) => setReason(e.target.value)} /></label>}
          <ul>
            {payments.map((p) => (
              <li key={p.id}>
                {new Date(p.paid_at).toLocaleString('pt-BR')}: {brl(p.amount)}
                {p.status === 'REVERSED' ? ' (estornado)' : <button disabled={busy || !reason.trim()} onClick={() => send(`/accounts/payments/${p.id}/reverse`, { reason })}>Estornar</button>}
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
            <label>De quem é<select name="classification" value={kind} onChange={(e) => setKind(e.target.value)}><option value="BUSINESS">Loja</option><option value="PERSONAL">Pessoal</option></select></label>
            <label>Categoria<select name="category_id">{options.categories.filter((c) => c.classification === kind).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            <label>Fornecedor (opcional)<select name="supplier_id"><option value="">Nenhum</option>{options.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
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
