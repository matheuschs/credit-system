import { useEffect, useMemo, useState } from 'react';
import { api } from '../../services/api.js';
import { brl } from '../../components/MoneyFields.jsx';
import useDebounced from '../../hooks/useDebounced.js';
import FiltersBar from '../../components/FiltersBar.jsx';
import PageHero from '../../components/PageHero.jsx';
import Pager from '../../components/Pager.jsx';
import Stat from '../../components/Stat.jsx';
import { paginate } from '../../components/paginate.js';
import { AlertTriangle, Camera, CalendarClock, HandCoins, Search, Users } from 'lucide-react';
import ScoreRing from '../../components/ScoreRing.jsx';
import Modal from '../../components/Modal.jsx';
import Sheet from './Sheet.jsx';
import SearchSelect from '../../components/SearchSelect.jsx';
import { opt, pairs } from '../../components/options.js';
import ImportFichaModal from '../../components/ImportFichaModal.jsx';

export default function Credit({ me }) {
  const [debtors, setDebtors] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [methods, setMethods] = useState([]);
  const [open, setOpen] = useState(null);
  const [picking, setPicking] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [situation, setSituation] = useState('');
  const [sort, setSort] = useState('overdue');
  const [page, setPage] = useState(1);
  const term = useDebounced(search.trim().toLowerCase());

  const load = () => api('/credit/customers').then((d) => { setDebtors(d); setError(''); }).catch((e) => setError(e.message));
  useEffect(() => {
    load();
    api('/sales/options').then((o) => { setMethods(o.methods); setCustomers(o.customers); }).catch((e) => setError(e.message));
  }, []);
  useEffect(() => { setPage(1); }, [term, situation, sort]);

  const filtered = useMemo(() => {
    const list = debtors.filter((c) => {
      const q = term;
      return (!q || String(c.full_name ?? '').toLowerCase().includes(q) || String(c.cpf ?? '').includes(q))
        && (!situation || (situation === 'overdue' ? Number(c.overdue) > 0 : Number(c.overdue) === 0));
    });
    return list.sort((a, b) => {
      if (sort === 'name') return String(a.full_name).localeCompare(String(b.full_name));
      if (sort === 'debt') return Number(b.debt) - Number(a.debt);
      return Number(b.overdue) - Number(a.overdue) || Number(b.debt) - Number(a.debt);
    });
  }, [debtors, term, situation, sort]);
  const view = paginate(filtered, page, 12);
  const totalDebt = debtors.reduce((s, c) => s + Number(c.debt ?? 0), 0);
  const totalOverdue = debtors.reduce((s, c) => s + Number(c.overdue ?? 0), 0);
  const overdueCount = debtors.filter((c) => Number(c.overdue) > 0).length;
  const dueCount = debtors.filter((c) => Number(c.debt) > 0).length;

  const clear = () => { setSearch(''); setSituation(''); setSort('overdue'); setPage(1); };

  return (
    <>
      <PageHero icon={HandCoins} tone="amber" title="Crediário" subtitle="Clientes com saldo em aberto, atrasos e score. Clique em um cliente para abrir a ficha.">
        {me?.role === 'ADMIN' && (
          <button onClick={() => setImporting(true)}><Camera size={16} aria-hidden="true" /> Importar foto da ficha</button>
        )}
        <button onClick={() => setPicking(true)}><Search size={16} aria-hidden="true" /> Abrir ficha de cliente</button>
      </PageHero>
      {error && <p role="alert">{error}</p>}

      <div className="stats">
        <Stat icon={HandCoins} tone="amber" label="Total devido" value={brl(totalDebt)} foot="Saldo em aberto dos clientes" />
        <Stat icon={AlertTriangle} tone="red" label="Total atrasado" value={brl(totalOverdue)} foot={`${overdueCount} ${overdueCount === 1 ? 'cliente' : 'clientes'} com atraso`} />
        <Stat icon={Users} tone="teal" label="Clientes devedores" value={dueCount} foot="Com saldo maior que zero" />
        <Stat icon={CalendarClock} tone="blue" label="Em dia" value={Math.max(0, debtors.length - overdueCount)} foot="Sem parcelas vencidas" />
      </div>

      <FiltersBar search={search} onSearch={setSearch} placeholder="Buscar cliente ou CPF…" srLabel="Buscar em crediário" onClear={clear}>
        <label>Situação
          <SearchSelect value={situation} onChange={(e) => setSituation(e.target.value)}
            placeholder="Todos" clearLabel="Todos" options={pairs({ overdue: 'Com atraso', ontime: 'Em dia' })} />
        </label>
        <label>Ordenar por
          <SearchSelect value={sort} onChange={(e) => setSort(e.target.value)}
            options={pairs({ overdue: 'Maior atraso', debt: 'Maior dívida', name: 'Nome' })} />
        </label>
      </FiltersBar>

      {!view.rows.length && (
        <div className="empty">
          <strong>Nenhum cliente encontrado</strong>
          <span>Quando uma venda for feita no crediário, o cliente aparece aqui.</span>
        </div>
      )}
      <div className="people">
        {view.rows.map((c) => (
          <button key={c.id} className="person" onClick={() => setOpen(c)}>
            <ScoreRing score={c.score?.score} band={c.score?.band} />
            <span className="who">
              <strong>{c.full_name}</strong>
              <span className="owes">Deve {brl(c.debt)}</span>
              {Number(c.overdue) > 0 && <span className="late">Atrasado: {brl(c.overdue)}</span>}
            </span>
          </button>
        ))}
      </div>
      {view.count > 0 && <Pager page={view.page} count={view.count} size={view.size} shown={view.rows.length} noun="clientes" onPage={setPage} />}

      {importing && <ImportFichaModal onClose={() => setImporting(false)} onDone={load} />}
      {picking && (
        <Modal title="Abrir ficha de cliente" onClose={() => setPicking(false)}>
          <form onSubmit={(e) => { e.preventDefault(); const c = customers.find((x) => x.id === new FormData(e.target).get('customer')); if (c) { setPicking(false); setOpen(c); } }}>
            <label>Cliente
              <SearchSelect name="customer" required placeholder="Escolha o cliente"
                searchPlaceholder="Buscar cliente por nome ou CPF…"
                options={opt(customers, (c) => `${c.full_name} (${c.cpf})`, (c) => `${c.full_name} ${c.cpf}`)} />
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
