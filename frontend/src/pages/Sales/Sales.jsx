import { useEffect, useState } from 'react';
import { api } from '../../services/api.js';
import { useSend } from '../../hooks/useSend.js';
import ScoreBadge from '../../components/ScoreBadge.jsx';
import { brl } from '../../components/MoneyFields.jsx';
import { Plus } from 'lucide-react';
import Modal from '../../components/Modal.jsx';
import PageHead from '../../components/PageHead.jsx';

const STATUS = { DRAFT: 'Rascunho', CONFIRMED: 'Confirmada', CANCELLED: 'Cancelada' };
const cents = (v) => Math.round(Number(String(v ?? '').replace(',', '.')) * 100) || 0;
const newItem = () => ({ product_id: '', quantity: 1 });
const newForm = () => ({ id: null, customer_id: '', discount: '0', items: [newItem()] });

export default function Sales({ me }) {
  const admin = me.role === 'ADMIN';
  const [options, setOptions] = useState({ customers: [], products: [], methods: [] });
  const [rows, setRows] = useState([]);
  const [receivables, setReceivables] = useState([]);
  const [form, setForm] = useState(newForm);
  const [selected, setSelected] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [payments, setPayments] = useState([]);
  const [lines, setLines] = useState([]);
  const [dueDate, setDueDate] = useState('');

  async function load() {
    setRows(await api('/sales'));
    setOptions(await api('/sales/options'));
    if (admin) setReceivables(await api('/sales/receivables'));
  }
  const { send, error, setError, busy } = useSend(load);
  const fail = (e) => setError(e.message);
  useEffect(() => { load().catch(fail); }, []);

  const change = (index, data) => setForm({ ...form, items: form.items.map((item, i) => (i === index ? { ...item, ...data } : item)) });
  const close = () => { setSelected(null); setForm(newForm()); };
  const inThirtyDays = () => { const d = new Date(); d.setDate(d.getDate() + 30); return d.toLocaleDateString('en-CA'); };
  async function open(row, action) {
    setSelected({ row, action });
    setPayments([{ payment_method_id: options.methods[0]?.id, amount: '' }]);
    setDueDate(inThirtyDays());
    setLines([]);
    if (action === 'confirm') {
      try { setLines(await api(`/sales/${row.id}`)); } catch (e) { fail(e); }
    }
  }
  const setPayment = (index, data) => setPayments(payments.map((p, i) => (i === index ? { ...p, ...data } : p)));

  async function save(event) {
    event.preventDefault();
    const { id, ...body } = form;
    if (await send(id ? `/sales/${id}` : '/sales', body)) { setForm(newForm()); setFormOpen(false); }
  }
  async function edit(row) {
    try {
      setSelected(null);
      setForm({ id: row.id, customer_id: row.customer_id ?? '', discount: row.discount, items: await api(`/sales/${row.id}`) });
      setFormOpen(true);
    } catch (e) { fail(e); }
  }
  const total = cents(selected?.row.total_amount);
  const paid = payments.reduce((sum, p) => sum + cents(p.amount), 0);
  const remaining = total - paid;
  const needsCustomer = remaining > 0 && !selected?.row.customer_id;
  const canConfirm = remaining >= 0 && !needsCustomer && total > 0;

  async function finish(event) {
    event.preventDefault();
    const data = new FormData(event.target);
    const body = selected.action === 'confirm' ? {
      payments: payments.filter((p) => cents(p.amount) > 0),
      ...(remaining > 0 && { plan: { installments: data.get('installments'), due_date: dueDate } }),
    } : {
      reason: data.get('reason'), return_stock: data.has('return_stock'), reverse_payments: data.has('reverse_payments'),
    };
    if (await send(`/sales/${selected.row.id}/${selected.action}`, body)) close();
  }

  return (
    <>
      <PageHead title="Vendas">
        <button onClick={() => { setForm(newForm()); setFormOpen(true); }}><Plus size={16} aria-hidden="true" /> Nova venda</button>
      </PageHead>
      {error && <p role="alert">{error}</p>}

      <h2>Vendas recentes</h2>
      <div className="scroll">
        <table>
          <thead><tr><th>Nº</th><th>Cliente</th><th>Total</th><th>Situação</th><th>Ações</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.id}</td><td>{r.customer ?? 'Não identificado'}</td><td>{brl(r.total_amount)}</td><td><span className={`badge ${r.status.toLowerCase()}`}>{STATUS[r.status]}</span></td>
                <td className="actions">
                  {r.status === 'DRAFT' && <><button onClick={() => edit(r)}>Editar</button><button onClick={() => open(r, 'confirm')}>Receber</button></>}
                  {(r.status === 'DRAFT' || (admin && r.status === 'CONFIRMED')) && <button onClick={() => open(r, 'cancel')}>Cancelar</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selected && (
        <Modal title={`${selected.action === 'confirm' ? 'Receber' : 'Cancelar'} venda nº ${selected.row.id}: ${brl(selected.row.total_amount)}`} onClose={() => setSelected(null)}>
          {error && <p role="alert">{error}</p>}
          <form key={selected.row.id + selected.action} onSubmit={finish}>
            {selected.action === 'confirm' ? (
              <>
                <ul className="lines">
                  {lines.map((l) => (
                    <li key={l.product_id}>{options.products.find((p) => p.id === l.product_id)?.name ?? 'Produto'} x{l.quantity}<span>{brl(l.quantity * l.unit_price)}</span></li>
                  ))}
                </ul>
                {payments.map((p, i) => (
                  <fieldset key={i}>
                    <legend>Pagamento {i + 1}</legend>
                    <label>Forma<select value={p.payment_method_id} onChange={(e) => setPayment(i, { payment_method_id: e.target.value })}>{options.methods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
                    <label>Quanto o cliente está pagando agora<input inputMode="decimal" placeholder="0,00" value={p.amount} onChange={(e) => setPayment(i, { amount: e.target.value })} /></label>
                    {remaining > 0 && <button type="button" onClick={() => setPayment(i, { amount: ((cents(p.amount) + remaining) / 100).toFixed(2) })}>Pagar tudo</button>}
                    {payments.length > 1 && <button type="button" onClick={() => setPayments(payments.filter((_, n) => n !== i))}>Remover</button>}
                  </fieldset>
                ))}
                <button type="button" onClick={() => setPayments([...payments, { payment_method_id: options.methods[0]?.id, amount: '' }])}>Outra forma de pagamento</button>
                <dl className="totals">
                  <div><dt>Preço da venda</dt><dd>{brl(total / 100)}</dd></div>
                  <div><dt>Pago agora</dt><dd>{brl(paid / 100)}</dd></div>
                  <div><dt>Ainda falta</dt><dd>{brl(Math.max(remaining, 0) / 100)}</dd></div>
                </dl>
                {remaining < 0 && <p role="alert">O valor pago passa do preço da venda.</p>}
                {needsCustomer && <p role="alert">Para deixar valor em aberto, edite o rascunho e escolha o cliente.</p>}
                {remaining > 0 && !needsCustomer && (
                  <>
                    <p>O que falta ({brl(remaining / 100)}) vira crediário no nome de {selected.row.customer}.</p>
                    {(() => {
                      const c = options.customers.find((x) => x.id === selected.row.customer_id);
                      const risky = c && (c.band === 'WARNING' || c.band === 'RISK');
                      return c && <p role={risky ? 'alert' : undefined}>Score do cliente: <ScoreBadge score={c.score} band={c.band} />{risky && ' Atenção ao liberar crediário para este cliente.'}</p>;
                    })()}
                    <label>Número de parcelas<input name="installments" type="number" min="1" max="60" defaultValue="1" required /></label>
                    <label>Primeiro vencimento<input type="date" required value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></label>
                  </>
                )}
              </>
            ) : (
              <>
                <label>Motivo<input name="reason" required maxLength="150" /></label>
                {selected.row.status === 'CONFIRMED' && (
                  <>
                    <label><span><input type="checkbox" name="return_stock" /> A mercadoria voltou para a loja</span></label>
                    <label><span><input type="checkbox" name="reverse_payments" /> Venda lançada por engano: retirar o valor do caixa</span></label>
                  </>
                )}
              </>
            )}
            <button disabled={busy || (selected.action === 'confirm' && !canConfirm)}>Concluir</button>
            <button type="button" onClick={close}>Voltar</button>
          </form>
        </Modal>
      )}

      {admin && (
        <>
          <h2>Cartão a receber</h2>
          {!receivables.length && <p>Nada pendente.</p>}
          {receivables.map((p) => (
            <form key={p.id} onSubmit={(e) => { e.preventDefault(); send(`/sales/payments/${p.id}/receive`, { amount: new FormData(e.target).get('amount') }); }}>
              <label>{p.sale_id ? `Venda nº ${p.sale_id}` : 'Crediário'}, {p.method}, {brl(p.amount)}. Valor que caiu na conta<input name="amount" inputMode="decimal" defaultValue={p.amount} required /></label>
              <button disabled={busy}>Marcar como pago</button>
            </form>
          ))}
        </>
      )}
      {formOpen && (
        <Modal title={form.id ? `Editar rascunho nº ${form.id}` : 'Nova venda'} onClose={() => { setFormOpen(false); setForm(newForm()); }}>
          {error && <p role="alert">{error}</p>}
          <form onSubmit={save}>
        <label>Cliente (opcional)
          <select value={form.customer_id} onChange={(e) => setForm({ ...form, customer_id: e.target.value })}>
            <option value="">Não identificado</option>{options.customers.map((c) => <option key={c.id} value={c.id}>{c.full_name} ({c.cpf})</option>)}
          </select>
        </label>
        {form.items.map((item, i) => (
          <fieldset key={i}>
            <legend>Item {i + 1}</legend>
            <label>Produto
              <select required value={item.product_id} onChange={(e) => change(i, { product_id: e.target.value })}>
                <option value="">Escolha</option>
                {options.products.map((p) => <option key={p.id} value={p.id}>{p.name}, {brl(p.sale_price)} ({p.stock_quantity > 0 ? `${p.stock_quantity} em estoque` : 'sem estoque'})</option>)}
              </select>
            </label>
            <label>Peças<input type="number" min="1" required value={item.quantity} onChange={(e) => change(i, { quantity: e.target.value })} /></label>
            {(() => {
              const product = options.products.find((p) => p.id === item.product_id);
              return product && Number(item.quantity) > product.stock_quantity && <span className="note">Sem estoque suficiente: a venda é permitida e o saldo ficará negativo até a próxima compra.</span>;
            })()}
            {form.items.length > 1 && <button type="button" onClick={() => setForm({ ...form, items: form.items.filter((_, n) => n !== i) })}>Remover item</button>}
          </fieldset>
        ))}
        <button type="button" onClick={() => setForm({ ...form, items: [...form.items, newItem()] })}>Adicionar item</button>
        {admin && <label>Desconto em reais<input inputMode="decimal" value={form.discount} onChange={(e) => setForm({ ...form, discount: e.target.value })} /></label>}
        <button disabled={busy}>Salvar rascunho</button>
      </form>
        </Modal>
      )}
    </>
  );
}
