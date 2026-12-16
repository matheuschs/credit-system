import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { api } from '../../services/api.js';
import { useSend } from '../../hooks/useSend.js';
import Modal from '../../components/Modal.jsx';
import PageHead from '../../components/PageHead.jsx';
import { Method, Place, brl, places } from '../../components/MoneyFields.jsx';

export default function Cash() {
  const [data, setData] = useState({ balances: [], history: [] });
  const [methods, setMethods] = useState([]);
  const [reversing, setReversing] = useState(null);
  const [manual, setManual] = useState(false);
  const [opening, setOpening] = useState(false);
  const load = () => api('/cash').then(setData);
  const { submit, send, error, setError, busy } = useSend(load);
  useEffect(() => {
    load().catch((e) => setError(e.message));
    api('/accounts/options').then((o) => setMethods(o.methods)).catch((e) => setError(e.message));
  }, []);
  const total = data.balances.reduce((sum, b) => sum + Math.round(b.balance * 100), 0) / 100;
  const pending = data.balances.filter((b) => !b.opened);

  async function reverse(event) {
    event.preventDefault();
    if (await send(`/cash/${reversing}/reverse`, { reason: new FormData(event.target).get('reason') })) setReversing(null);
  }

  return (
    <>
      <PageHead title={`Caixa: ${brl(total)}`}>
        {pending.length > 0 && <button onClick={() => setOpening(true)}>Saldo inicial</button>}
        <button onClick={() => setManual(true)}><Plus size={16} aria-hidden="true" /> Lançamento manual</button>
      </PageHead>
      {total < 0 && <p role="alert">O saldo está negativo. Confira os lançamentos.</p>}
      {error && <p role="alert">{error}</p>}
      <ul>{data.balances.map((b) => <li key={b.money_location}>{places[b.money_location]}: {brl(b.balance)}</li>)}</ul>

      <h2>Últimos lançamentos</h2>
      <ul>
        {data.history.map((t) => (
          <li key={t.id}>
            {new Date(t.occurred_at).toLocaleString('pt-BR')}: {t.direction === 'IN' ? '+' : '−'} {brl(t.amount)}, {t.description} ({places[t.money_location]})
            {t.source_type === 'MANUAL' && !t.reversal_of_id && !t.reversed && <button onClick={() => setReversing(t.id)}>Estornar</button>}
          </li>
        ))}
      </ul>

      {opening && (
        <Modal title="Saldo inicial" onClose={() => setOpening(false)}>
          {error && <p role="alert">{error}</p>}
          <p>Quanto havia em cada local quando você começou a usar o sistema. Só pode ser informado uma vez.</p>
          {pending.map((b) => (
            <form key={b.money_location} onSubmit={submit('/cash/opening', undefined, () => setOpening(false))}>
              <input type="hidden" name="money_location" value={b.money_location} />
              <label>{places[b.money_location]}<input name="amount" inputMode="decimal" required /></label>
              <button disabled={busy}>Salvar saldo inicial</button>
            </form>
          ))}
        </Modal>
      )}
      {manual && (
        <Modal title="Lançamento manual" onClose={() => setManual(false)}>
          {error && <p role="alert">{error}</p>}
          <p>Para entradas e retiradas avulsas. Contas são pagas na tela Contas.</p>
          <form onSubmit={submit('/cash/manual', undefined, () => setManual(false))}>
            <label>Tipo<select name="direction"><option value="IN">Entrada</option><option value="OUT">Saída</option></select></label>
            <label>Valor<input name="amount" inputMode="decimal" required /></label>
            <label>Descrição<input name="description" required maxLength="200" /></label>
            <Place />
            <Method methods={methods} />
            <div className="form-actions"><button disabled={busy}>Lançar</button><button type="button" onClick={() => setManual(false)}>Cancelar</button></div>
          </form>
        </Modal>
      )}
      {reversing && (
        <Modal title="Estornar lançamento" onClose={() => setReversing(null)}>
          {error && <p role="alert">{error}</p>}
          <form onSubmit={reverse}>
            <label>Motivo do estorno<input name="reason" required maxLength="150" /></label>
            <div className="form-actions"><button disabled={busy}>Confirmar estorno</button><button type="button" onClick={() => setReversing(null)}>Voltar</button></div>
          </form>
        </Modal>
      )}
    </>
  );
}
