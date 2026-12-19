import { useEffect, useState } from 'react';
import { api } from '../../services/api.js';
import { brl } from '../../components/MoneyFields.jsx';
import { Search } from 'lucide-react';
import PageHead from '../../components/PageHead.jsx';
import ScoreRing from '../../components/ScoreRing.jsx';
import Modal from '../../components/Modal.jsx';
import Sheet from './Sheet.jsx';

export default function Credit({ me }) {
  const [debtors, setDebtors] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [methods, setMethods] = useState([]);
  const [open, setOpen] = useState(null);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState('');
  const load = () => api('/credit/customers').then(setDebtors).catch((e) => setError(e.message));
  useEffect(() => {
    load();
    api('/sales/options').then((o) => { setMethods(o.methods); setCustomers(o.customers); }).catch((e) => setError(e.message));
  }, []);

  return (
    <>
      <PageHead title="Crediário">
        <button onClick={() => setPicking(true)}><Search size={16} aria-hidden="true" /> Abrir ficha de cliente</button>
      </PageHead>
      <p className="note">Clique em um cliente para abrir a ficha.</p>
      {error && <p role="alert">{error}</p>}
      {!debtors.length && (
        <div className="empty">
          <strong>Nenhum cliente com saldo em aberto</strong>
          <span>Quando uma venda for feita no crediário, o cliente aparece aqui.</span>
        </div>
      )}
      <div className="people">
        {debtors.map((c) => (
          <button key={c.id} className="person" onClick={() => setOpen(c)}>
            <ScoreRing score={c.score.score} band={c.score.band} />
            <span className="who">
              <strong>{c.full_name}</strong>
              <span className="owes">Deve {brl(c.debt)}</span>
              {Number(c.overdue) > 0 && <span className="late">Atrasado: {brl(c.overdue)}</span>}
            </span>
          </button>
        ))}
      </div>
      {picking && (
        <Modal title="Abrir ficha de cliente" onClose={() => setPicking(false)}>
          <form onSubmit={(e) => { e.preventDefault(); const c = customers.find((x) => x.id === new FormData(e.target).get('customer')); if (c) { setPicking(false); setOpen(c); } }}>
            <label>Cliente
              <select name="customer" required defaultValue="">
                <option value="" disabled>Escolha o cliente</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.full_name} ({c.cpf})</option>)}
              </select>
            </label>
            <div className="form-actions"><button>Abrir ficha</button><button type="button" onClick={() => setPicking(false)}>Cancelar</button></div>
          </form>
        </Modal>
      )}
      {open && (
        <Modal title="Crediário" onClose={() => setOpen(null)}>
          <Sheet customerId={open.id} me={me} methods={methods} onChange={load} />
        </Modal>
      )}
    </>
  );
}
