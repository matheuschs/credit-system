import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { api } from '../../services/api.js';
import { useSend } from '../../hooks/useSend.js';
import Modal from '../../components/Modal.jsx';
import PageHead from '../../components/PageHead.jsx';
import { Method, Place, brl } from '../../components/MoneyFields.jsx';

const CLASSES = { BUSINESS: 'Loja', PERSONAL: 'Pessoal' };

export default function Expenses() {
  const [options, setOptions] = useState({ categories: [], methods: [] });
  const [data, setData] = useState({ rows: [], totals: [] });
  const [month, setMonth] = useState(new Date().toLocaleDateString('en-CA').slice(0, 7));
  const [kind, setKind] = useState('BUSINESS');
  const [reason, setReason] = useState('');
  const [modal, setModal] = useState(null); // 'expense' ou 'category'
  const loadOptions = () => api('/expenses/options').then(setOptions);
  const load = () => api(`/expenses?month=${month}`).then(setData);
  const { send, submit, error, setError, busy } = useSend(async () => { await load(); await loadOptions(); });
  const fail = (e) => setError(e.message);
  useEffect(() => { loadOptions().catch(fail); }, []);
  useEffect(() => { if (month) load().catch(fail); }, [month]);
  const close = () => setModal(null);

  return (
    <>
      <PageHead title="Gastos">
        <button onClick={() => setModal('category')}>Nova categoria</button>
        <button onClick={() => setModal('expense')}><Plus size={16} aria-hidden="true" /> Novo gasto</button>
      </PageHead>
      <p className="note">Despesas variáveis, que poderiam ser evitadas. Água, energia, fatura e financiamento ficam em Contas.</p>
      {error && <p role="alert">{error}</p>}

      <h2>Gastos do mês</h2>
      <label>Mês<input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></label>
      <ul>{data.totals.map((t) => <li key={t.classification}>{CLASSES[t.classification]}: {brl(t.total)}</li>)}</ul>
      {!data.rows.length ? <p>Nenhum gasto neste mês.</p> : (
        <label>Motivo (para estornar)<input value={reason} maxLength="150" onChange={(e) => setReason(e.target.value)} /></label>
      )}
      <ul>
        {data.rows.map((g) => (
          <li key={g.id}>
            {new Date(g.paid_at).toLocaleDateString('pt-BR')}: {g.description}, {brl(g.amount)} ({CLASSES[g.classification]}, {g.category})
            {g.status === 'REVERSED' ? ' (estornado)' : <button disabled={busy || !reason.trim()} onClick={() => send(`/expenses/${g.id}/reverse`, { reason })}>Estornar</button>}
          </li>
        ))}
      </ul>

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
