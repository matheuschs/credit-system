import { useEffect, useState } from 'react';
import { Boxes, FileText, HandCoins, KeyRound, LayoutDashboard, LogOut, Package, Receipt, ShieldCheck, ShoppingCart, Truck, UserRound, Wallet } from 'lucide-react';
import ThemeToggle from './components/ThemeToggle.jsx';
import { setStoreTimezone } from './utils/dates.js';
import { api } from './services/api.js';
import Login from './pages/Login/Login.jsx';
import Dashboard from './pages/Dashboard/Dashboard.jsx';
import Sales from './pages/Sales/Sales.jsx';
import Credit from './pages/Credit/Credit.jsx';
import Records from './pages/Records/Records.jsx';
import Products from './pages/Products/Products.jsx';
import Purchases from './pages/Purchases/Purchases.jsx';
import Cash from './pages/Cash/Cash.jsx';
import Accounts from './pages/Accounts/Accounts.jsx';
import Expenses from './pages/Expenses/Expenses.jsx';
import Users from './pages/Users/Users.jsx';
import Account from './pages/Account/Account.jsx';

// [chave, rótulo, ícone, só empresário]
const MENU = [
  ['Operação', [['dashboard', 'Painel', LayoutDashboard, true], ['sales', 'Vendas', ShoppingCart], ['credit', 'Crediário', HandCoins], ['customers', 'Clientes', UserRound]]],
  ['Estoque', [['products', 'Produtos', Package], ['suppliers', 'Fornecedores', Truck], ['purchases', 'Mercadorias', Boxes, true]]],
  ['Financeiro', [['cash', 'Caixa', Wallet, true], ['accounts', 'Contas', FileText, true], ['expenses', 'Gastos', Receipt, true]]],
  ['Sistema', [['users', 'Usuários', ShieldCheck, true], ['account', 'Minha senha', KeyRound]]],
];

export default function App() {
  const [user, setUser] = useState(undefined);
  const [error, setError] = useState('');
  const [tab, setTab] = useState(null);

  useEffect(() => {
    api('/auth/me').then((u) => { setError(''); setStoreTimezone(u.store_timezone); setUser(u); }).catch((e) => {
      setUser(null);
      if (e.status !== 401) setError(e.message);
    });
  }, []);

  async function logout() {
    try {
      await api('/auth/logout', { method: 'POST' });
      setUser(null);
    } catch (e) {
      if (e.status === 401) setUser(null);
      else setError(e.message);
    }
  }
  const leave = () => { setUser(null); setTab(null); };

  if (user === undefined) return <p className="loading">Carregando…</p>;
  if (!user) return <Login onLogin={(u) => { setError(''); setStoreTimezone(u.store_timezone); setUser(u); }} initialError={error} />;

  const admin = user.role === 'ADMIN';
  const current = tab ?? (admin ? 'dashboard' : 'sales');
  const pages = {
    dashboard: <Dashboard onNavigate={setTab} />, sales: <Sales me={user} />, credit: <Credit me={user} />, purchases: <Purchases onNavigate={setTab} />,
    customers: <Records kind="customers" me={user} />, products: <Products me={user} />, suppliers: <Records kind="suppliers" me={user} />,
    cash: <Cash />, accounts: <Accounts />, expenses: <Expenses />, users: <Users me={user} />, account: <Account onChanged={leave} />,
  };

  return (
    <div className="app">
      <aside>
        <div className="brand">Gestão financeira</div>
        <nav aria-label="Menu principal">
          {MENU.map(([group, items]) => {
            const visible = items.filter(([, , , adminOnly]) => admin || !adminOnly);
            return (
              <div key={group} className="group">
                <span>{group}</span>
                {visible.map(([key, label, Icon]) => (
                  <button key={key} aria-current={current === key ? 'page' : undefined} onClick={() => { setError(''); setTab(key); }}>
                    <Icon size={18} aria-hidden="true" />{label}
                  </button>
                ))}
              </div>
            );
          })}
        </nav>
      </aside>
      <div className="content">
        <header>
          <ThemeToggle />
          <span>{user.name} <small>{admin ? 'Empresário' : 'Funcionário'}</small></span>
          <button className="ghost" onClick={logout}><LogOut size={16} aria-hidden="true" /> Sair</button>
        </header>
        <main key={current} className={current === 'dashboard' ? 'wide' : undefined}>
          {error && <p role="alert">{error}</p>}
          {pages[current]}
        </main>
      </div>
    </div>
  );
}
