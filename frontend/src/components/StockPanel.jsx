import { useEffect, useState } from 'react';
import { api } from '../services/api.js';
import { useSend } from '../hooks/useSend.js';

export default function StockPanel({ product, onDone, onClose }) {
  const [history, setHistory] = useState([]);
  const load = () => api(`/stock/movements?product_id=${product.id}`).then((d) => { setHistory(d); setError(''); });
  const { submit, error, setError, busy } = useSend(async () => { await load(); onDone(); });
  useEffect(() => { load().catch((e) => setError(e.message)); }, [product.id]);

  return (
    <>
      {error && <p role="alert">{error}</p>}
      <form onSubmit={(e) => submit('/stock/adjustments', { ...Object.fromEntries(new FormData(e.target)), product_id: product.id })(e)}>
        <label>Peças (use negativo para saída)<input name="quantity_delta" type="number" step="1" required /></label>
        <label>Motivo<input name="reason" required maxLength="200" /></label>
        <div className="form-actions">
          <button disabled={busy}>Ajustar estoque</button>
          <button type="button" onClick={onClose}>Fechar</button>
        </div>
      </form>
      <ul>
        {history.map((m) => (
          <li key={m.id}>
            {new Date(m.created_at).toLocaleString('pt-BR')}: {m.quantity_delta > 0 ? '+' : ''}{m.quantity_delta}, saldo {m.balance_after}. {m.reason ?? 'Estoque inicial'} ({m.user_name})
          </li>
        ))}
      </ul>
    </>
  );
}
