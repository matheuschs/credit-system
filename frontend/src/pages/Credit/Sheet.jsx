import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import ScoreBadge from '../../components/ScoreBadge.jsx';
import ScoreRing from '../../components/ScoreRing.jsx';
import { api } from '../../services/api.js';
import { useSend } from '../../hooks/useSend.js';
import { brl } from '../../components/MoneyFields.jsx';
import { today } from '../../utils/dates.js';
import SearchSelect from '../../components/SearchSelect.jsx';
import { opt } from '../../components/options.js';

const cents = (v) => Math.round(Number(String(v ?? '').replace(',', '.')) * 100) || 0;
const show = (d) => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10).split('-').reverse().join('/') : '—');

function DueRow({ i, admin, patch, busy }) {
  const [date, setDate] = useState(i.due_date);
  const [own, setOwn] = useState(false);
  return (
    <tr>
      <td>{i.number}</td>
      <td>{brl(i.amount)}</td>
      <td><input type="date" value={date} disabled={!admin} onChange={(e) => setDate(e.target.value)} aria-label={`Vencimento da parcela ${i.number}`} />{i.changes > 0 && <small> alterado {i.changes}x</small>}</td>
      {admin && (
        <td className="actions">
          <label><span><input type="checkbox" checked={own} onChange={(e) => setOwn(e.target.checked)} /> Correção minha (não penaliza o cliente)</span></label>
          <button disabled={busy || date === i.due_date} onClick={() => patch(`/credit/installments/${i.id}/due`, { due_date: date, penalize: !own })}>Salvar</button>
        </td>
      )}
    </tr>
  );
}

function Card({ s, admin, methods, customerId, reason, send, patch, busy }) {
  const [editing, setEditing] = useState(null);
  const [entry, setEntry] = useState({ day: today(), amount: '', method: methods[0]?.id ?? '' });
  let rest = cents(s.total_amount);
  const rows = s.lines.map((l) => { rest -= cents(l.amount); return { ...l, saldo: rest / 100 }; });
  const first = s.installments[0];

  async function add() {
    const body = { payment_method_id: entry.method, amount: entry.amount, sale_id: s.id };
    if (admin && entry.day !== today()) body.paid_on = entry.day;
    if (await send(`/credit/customers/${customerId}/payments`, body)) setEntry({ ...entry, amount: '' });
  }

  return (
    <section className="paper">
      <h3>Venda nº {s.id}{!s.installments.length || Number(s.remaining) === 0 ? ' (quitada)' : ''}</h3>
      <form className="grid" onSubmit={(e) => { e.preventDefault(); const d = new FormData(e.target); patch(`/credit/sheets/${s.id}`, { description: d.get('description'), sold_on: d.get('sold_on') }); }}>
        <label>Objeto<input name="description" defaultValue={s.description ?? s.products ?? ''} maxLength="200" required disabled={!admin} /></label>
        <label>Data da venda<input name="sold_on" type="date" defaultValue={s.sold_on} required disabled={!admin} /></label>
        {admin && <div className="form-actions"><button disabled={busy}>Salvar objeto e data</button></div>}
      </form>
      <p className="plan">
        Prestação: <strong>{s.installments.length} x {first ? brl(first.amount) : '-'}</strong>
        {first && <> a partir de {show(first.due_date)}</>}. Valor total: <strong>{brl(s.total_amount)}</strong>.
      </p>
      {admin && (
        <details>
          <summary>Refazer parcelas {s.manual && 'ou valor total'}</summary>
          <form className="grid" onSubmit={(e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); if (!d.total) delete d.total; send(`/credit/sheets/${s.id}/plan`, d); }}>
            {s.manual && <label>Novo valor total (opcional)<input name="total" inputMode="decimal" /></label>}
            <label>Número de parcelas<input name="installments" type="number" min="1" max="60" defaultValue={s.installments.length || 1} required /></label>
            <label>Primeiro vencimento<input name="first_due_date" type="date" defaultValue={first?.due_date} required /></label>
            <div className="form-actions"><button disabled={busy}>Refazer parcelas</button></div>
            <p className="note">Só é possível enquanto não houver recebimentos nas parcelas.</p>
          </form>
        </details>
      )}
      <details>
        <summary>Vencimentos das parcelas</summary>
        <table className="ledger">
          <thead><tr><th>Parcela</th><th>Valor</th><th>Vencimento</th>{admin && <th>Ações</th>}</tr></thead>
          <tbody>{s.installments.map((i) => <DueRow key={`${i.id}-${i.due_date}`} i={i} admin={admin} patch={patch} busy={busy} />)}</tbody>
        </table>
        <p className="note">Mudar o vencimento tira pontos do score do cliente, a menos que seja uma correção sua.</p>
      </details>
      <table className="ledger">
        <thead><tr><th>Data</th><th>Imp.</th><th>Saldo</th><th>Ações</th></tr></thead>
        <tbody>
          {rows.map((l) => (editing?.id === l.id ? (
            <tr key={l.id}>
              <td><input type="date" value={editing.day} onChange={(e) => setEditing({ ...editing, day: e.target.value })} /></td>
              <td><input inputMode="decimal" value={editing.amount} onChange={(e) => setEditing({ ...editing, amount: e.target.value })} /></td>
              <td />
              <td className="actions">
                <button disabled={busy} onClick={async () => { if (await send(`/credit/lines/${l.id}/edit`, { amount: editing.amount, date: editing.day })) setEditing(null); }}>Salvar</button>
                <button onClick={() => setEditing(null)}>Cancelar</button>
              </td>
            </tr>
          ) : (
            <tr key={`${l.type}${l.id}`}>
              <td>{show(l.day)}</td>
              <td>{brl(l.amount)}{l.type === 'DOWN' && ' (entrada)'}{l.status === 'PENDING' && ' (cartão a receber)'}</td>
              <td>{brl(l.saldo)}</td>
              <td className="actions">
                {admin && l.type === 'PAYMENT' && !l.shared && Number(l.extras) === 0 && <button onClick={() => setEditing({ id: l.id, day: l.day, amount: l.amount })}>Editar</button>}
                {admin && l.type === 'PAYMENT' && <button disabled={busy || !reason.trim()} title="Preencha o motivo acima" onClick={() => send(`/credit/payments/${l.id}/reverse`, { reason })}>Excluir</button>}
              </td>
            </tr>
          )))}
          <tr className="add">
            <td><input type="date" value={entry.day} max={today()} disabled={!admin} onChange={(e) => setEntry({ ...entry, day: e.target.value })} aria-label="Data do pagamento" /></td>
            <td><input inputMode="decimal" placeholder="0,00" value={entry.amount} onChange={(e) => setEntry({ ...entry, amount: e.target.value })} aria-label="Valor pago" /></td>
            <td />
            <td className="actions">
              <span className="add-actions">
                <SearchSelect value={entry.method} onChange={(e) => setEntry({ ...entry, method: e.target.value })}
                  placeholder="Forma de pagamento" options={opt(methods)} />
                <button disabled={busy || !cents(entry.amount)} onClick={add}>Lançar</button>
              </span>
            </td>
          </tr>
        </tbody>
      </table>
      <dl className="totals">
        <div><dt>Pago neste mês</dt><dd>{brl(s.paid_month)}</dd></div>
        <div><dt>Pago no total</dt><dd>{brl(s.paid_total)}</dd></div>
        <div><dt>Ainda falta</dt><dd>{brl(s.remaining)}</dd></div>
      </dl>
    </section>
  );
}

export default function Sheet({ customerId, me, methods, onChange }) {
  const admin = me.role === 'ADMIN';
  const [data, setData] = useState(null);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [index, setIndex] = useState(0); // 0 = ficha mais recente
  const count = data?.sheets.length;
  useEffect(() => { setIndex(0); }, [count]);
  async function load() {
    setData(await api(`/credit/customers/${customerId}`));
    setError('');
    onChange();
  }
  const { send, error, setError, busy } = useSend(load);
  useEffect(() => { load().catch((e) => setError(e.message)); }, [customerId]);

  async function patch(path, body) {
    setSaving(true);
    setError('');
    try { await api(path, { method: 'PATCH', body }); await load(); } catch (e) { setError(e.message); } finally { setSaving(false); }
  }

  if (!data) return error ? <p role="alert">{error}</p> : <p>Carregando…</p>;
  const c = data.customer;
  const field = (name, label, props = {}) => <label>{label}<input name={name} defaultValue={c[name] ?? ''} {...props} /></label>;
  const blocked = busy || saving;

  const list = [...data.sheets].reverse();
  const current = list[Math.min(index, list.length - 1)];
  return (
    <>
      <div className="sheet-nav">
        {list.length > 0 && (
          <>
            <button type="button" aria-label="Ficha anterior (mais antiga)" disabled={index >= list.length - 1} onClick={() => setIndex(index + 1)}><ChevronLeft size={18} aria-hidden="true" /></button>
            <span>Ficha {list.length - index} de {list.length}{index === 0 && ' (mais recente)'}</span>
            <button type="button" aria-label="Ficha seguinte (mais nova)" disabled={index === 0} onClick={() => setIndex(index - 1)}><ChevronRight size={18} aria-hidden="true" /></button>
          </>
        )}
        <span className="spacer" />
        <ScoreRing size={44} score={data.score.score} band={data.score.band} label />
      </div>
      {error && <p role="alert">{error}</p>}
      <form className="paper grid" key={`c${c.id}`} onSubmit={(e) => { e.preventDefault(); patch(`/customers/${c.id}`, Object.fromEntries(new FormData(e.target))); }}>
        {field('full_name', 'Nome', { required: true, maxLength: 150 })}
        {field('cpf', 'CPF', { required: true, disabled: !admin })}
        {field('phone', 'Telefone')}
        {field('street', 'Rua')}
        {field('street_number', 'Nº')}
        {field('district', 'Bairro')}
        {field('city', 'Cidade')}
        <div className="form-actions"><button disabled={blocked}>Salvar dados do cliente</button></div>
      </form>

      <details>
        <summary>Como o score foi calculado</summary>
        <p className="note">O score vai de 0 a 100 e começa na primeira parcela paga. Cada parcela vale 100 pontos se paga inteira até 2 dias depois do vencimento; se for paga em até 7 dias, o valor conta 70%; em até 30 dias, 40%; depois disso, 0. Pagar adiantado dá até 10 pontos extras por parcela, e cada mudança de vencimento tira 10. O score é a média das parcelas já avaliadas.</p>
        <ul>
          {data.score.items.map((it) => (
            <li key={it.id}>Venda nº {it.sale_id}, parcela {it.number} ({show(it.due_date)}): {it.evaluated ? `${it.points} pontos` : 'ainda não avaliada'}</li>
          ))}
          {!data.score.items.length && <li>Sem parcelas avaliadas.</li>}
        </ul>
      </details>
      {admin && data.sheets.length > 0 && (
        <label>Motivo (necessário para excluir um lançamento)<input value={reason} maxLength="150" onChange={(e) => setReason(e.target.value)} /></label>
      )}
      {!data.sheets.length && <p>Este cliente ainda não tem ficha de crediário.</p>}
      {current && <Card key={current.id} s={current} admin={admin} methods={methods} customerId={customerId} reason={reason} send={send} patch={patch} busy={blocked} />}

      {admin && (
        <details>
          <summary>Nova ficha de crediário (venda avulsa)</summary>
          <form className="grid" onSubmit={async (e) => {
            e.preventDefault();
            const d = Object.fromEntries(new FormData(e.target));
            const body = { description: d.description, sold_on: d.sold_on, total: d.total, installments: d.installments, first_due_date: d.first_due_date };
            if (cents(d.down_amount)) body.down = { amount: d.down_amount, payment_method_id: d.method, paid_on: d.sold_on };
            if (await send(`/credit/customers/${customerId}/sheets`, body)) {
              e.target.reset();
              e.target.closest('details').open = false;
            }
          }}>
            <label>Objeto<input name="description" required maxLength="200" /></label>
            <label>Data da venda<input name="sold_on" type="date" max={today()} required defaultValue={today()} /></label>
            <label>Valor total<input name="total" inputMode="decimal" required /></label>
            <label>Entrada já paga (opcional)<input name="down_amount" inputMode="decimal" /></label>
            <label>Forma da entrada<SearchSelect name="method" defaultValue={methods[0]?.id} options={opt(methods)} /></label>
            <label>Número de parcelas<input name="installments" type="number" min="1" max="60" defaultValue="1" required /></label>
            <label>Primeiro vencimento<input name="first_due_date" type="date" required /></label>
            <div className="form-actions"><button disabled={blocked}>Criar ficha</button></div>
            <p className="note">Venda sem produto do estoque, como as fichas antigas de papel. Pagamentos com data anterior ao saldo inicial do caixa ficam só na ficha e não mudam o saldo do caixa.</p>
          </form>
        </details>
      )}

      {admin && data.installments.length > 0 && (
        <details>
          <summary>Receber com juros, multa ou desconto, ou escolher parcelas</summary>
          <form key={data.installments.length} onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.target);
            const adjustments = data.installments.map((i) => {
              const entry = { installment_id: i.id };
              for (const name of ['interest', 'fine', 'discount']) if (f.get(`${name}-${i.id}`)) entry[name] = f.get(`${name}-${i.id}`);
              return entry;
            }).filter((a) => Object.keys(a).length > 1);
            const body = { payment_method_id: f.get('method'), amount: f.get('amount') };
            if (f.getAll('chosen').length) body.installment_ids = f.getAll('chosen');
            if (adjustments.length) body.adjustments = adjustments;
            if (await send(`/credit/customers/${customerId}/payments`, body)) e.target.reset();
          }}>
            {data.installments.map((i) => (
              <fieldset key={i.id}>
                <legend>Venda nº {i.sale_id}, parcela {i.number}</legend>
                <span>Vence em {show(i.due_date)}, saldo {brl(i.balance)}</span>
                <label><span><input type="checkbox" name="chosen" value={i.id} /> Escolher esta parcela</span></label>
                <label>Juros<input name={`interest-${i.id}`} inputMode="decimal" /></label>
                <label>Multa<input name={`fine-${i.id}`} inputMode="decimal" /></label>
                <label>Desconto<input name={`discount-${i.id}`} inputMode="decimal" /></label>
              </fieldset>
            ))}
            <label>Valor recebido<input name="amount" inputMode="decimal" required /></label>
            <label>Forma<SearchSelect name="method" defaultValue={methods[0]?.id} options={opt(methods)} /></label>
            <button disabled={blocked}>Receber</button>
          </form>
        </details>
      )}
    </>
  );
}
