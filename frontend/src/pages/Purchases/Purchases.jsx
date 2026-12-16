import { useEffect, useState } from 'react';
import { api } from '../../services/api.js';
import { useSend } from '../../hooks/useSend.js';
import { Method, Place, brl } from '../../components/MoneyFields.jsx';
import { Plus } from 'lucide-react';
import Modal from '../../components/Modal.jsx';
import PageHead from '../../components/PageHead.jsx';

const STATUS = { DRAFT: 'Rascunho', CONFIRMED: 'Confirmada', CANCELLED: 'Cancelada' };
const emptyItem = () => ({ product_id: '', quantity: 1, unit_cost: '' });
const emptyForm = () => ({ id: null, supplier_id: '', purchase_date: new Date().toLocaleDateString('en-CA'), items: [emptyItem()] });

export default function Purchases() {
  const [options, setOptions] = useState({ suppliers: [], products: [], methods: [] });
  const [rows, setRows] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [selected, setSelected] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [mode, setMode] = useState('CASH');
  const load = () => api('/purchases').then(setRows);
  const { send, error, setError, busy } = useSend(load);
  const fail = (e) => setError(e.message);
  useEffect(() => {
    load().catch(fail);
    Promise.all([api('/purchases/options'), api('/accounts/options')])
      .then(([a, b]) => setOptions({ ...a, methods: b.methods })).catch(fail);
  }, []);

  const setItem = (index, change) => setForm({ ...form, items: form.items.map((item, i) => (i === index ? { ...item, ...change } : item)) });

  async function save(event) {
    event.preventDefault();
    const { id, ...body } = form;
    if (await send(id ? `/purchases/${id}` : '/purchases', body)) { setForm(emptyForm()); setFormOpen(false); }
  }
  async function edit(row) {
    try {
      setForm({ id: row.id, supplier_id: row.supplier_id, purchase_date: row.purchase_date, items: await api(`/purchases/${row.id}`) });
      setFormOpen(true);
      setSelected(null);
    } catch (e) { fail(e); }
  }
  async function finish(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.target));
    if (await send(`/purchases/${selected.row.id}/${selected.action}`, body)) close();
  }
  const close = () => { setSelected(null); setForm(emptyForm()); };

  return (
    <>
      <PageHead title="Compras">
        <button onClick={() => { setForm(emptyForm()); setFormOpen(true); }}><Plus size={16} aria-hidden="true" /> Nova compra</button>
      </PageHead>
      {error && <p role="alert">{error}</p>}
      <div className="scroll">
        <table>
          <thead><tr><th>Nº</th><th>Fornecedor</th><th>Data</th><th>Total</th><th>Situação</th><th>Ações</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.id}</td><td>{r.supplier}</td><td>{r.purchase_date.split('-').reverse().join('/')}</td>
                <td>{brl(r.total_amount)}</td><td><span className={`badge ${r.status.toLowerCase()}`}>{STATUS[r.status]}</span></td>
                <td className="actions">
                  {r.status === 'DRAFT' && <button onClick={() => edit(r)}>Editar</button>}
                  {r.status === 'DRAFT' && <button onClick={() => setSelected({ row: r, action: 'confirm' })}>Confirmar</button>}
                  {r.status !== 'CANCELLED' && <button onClick={() => setSelected({ row: r, action: 'cancel' })}>Cancelar</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selected && (
        <Modal title={`${selected.action === 'confirm' ? 'Confirmar' : 'Cancelar'} compra nº ${selected.row.id}`} onClose={() => setSelected(null)}>
          {error && <p role="alert">{error}</p>}
          <form key={selected.row.id + selected.action} onSubmit={finish}>
            {selected.action === 'cancel' ? <label>Motivo<input name="reason" required maxLength="150" /></label> : (
              <>
                <label>Pagamento
                  <select name="mode" value={mode} onChange={(e) => setMode(e.target.value)}>
                    <option value="CASH">À vista (sai do caixa agora)</option><option value="TERM">A prazo ou parcelado</option>
                  </select>
                </label>
                {mode === 'CASH' ? <><Method methods={options.methods} /><Place /></> : (
                  <>
                    <label>Primeiro vencimento<input name="due_date" type="date" required /></label>
                    <label>Número de parcelas<input name="installments" type="number" min="1" max="360" defaultValue="1" required /></label>
                  </>
                )}
              </>
            )}
            <button disabled={busy}>Concluir</button>
            <button type="button" onClick={close}>Voltar</button>
          </form>
        </Modal>
      )}

      {formOpen && (
        <Modal title={form.id ? `Editar rascunho nº ${form.id}` : 'Nova compra'} onClose={() => { setFormOpen(false); setForm(emptyForm()); }}>
          {error && <p role="alert">{error}</p>}
          <form onSubmit={save}>
        <label>Fornecedor
          <select required value={form.supplier_id} onChange={(e) => setForm({ ...form, supplier_id: e.target.value })}>
            <option value="">Escolha</option>{options.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label>Data<input type="date" required value={form.purchase_date} onChange={(e) => setForm({ ...form, purchase_date: e.target.value })} /></label>
        {form.items.map((item, i) => (
          <fieldset key={i}>
            <legend>Item {i + 1}</legend>
            <label>Produto
              <select required value={item.product_id} onChange={(e) => setItem(i, { product_id: e.target.value, unit_cost: options.products.find((p) => p.id === e.target.value)?.cost_price ?? '' })}>
                <option value="">Escolha</option>{options.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label>Peças<input type="number" min="1" required value={item.quantity} onChange={(e) => setItem(i, { quantity: e.target.value })} /></label>
            <label>Custo por peça<input inputMode="decimal" required value={item.unit_cost} onChange={(e) => setItem(i, { unit_cost: e.target.value })} /></label>
            {form.items.length > 1 && <button type="button" onClick={() => setForm({ ...form, items: form.items.filter((_, n) => n !== i) })}>Remover item</button>}
          </fieldset>
        ))}
        <button type="button" onClick={() => setForm({ ...form, items: [...form.items, emptyItem()] })}>Adicionar item</button>
        <button disabled={busy}>Salvar rascunho</button>
      </form>
        </Modal>
      )}
    </>
  );
}
