import { useState } from 'react';
import { api } from '../../services/api.js';

import ThemeToggle from '../../components/ThemeToggle.jsx';

export default function Login({ onLogin, initialError }) {
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      onLogin(await api('/auth/login', { method: 'POST', body: Object.fromEntries(new FormData(event.target)) }));
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <div className="theme-corner"><ThemeToggle /></div>
      <h1>Gestão financeira</h1>
      <p className="note">Entre com seu e-mail e senha.</p>
      <form onSubmit={submit}>
        <label>E-mail<input name="email" type="email" autoComplete="username" required /></label>
        <label>Senha<input name="password" type="password" autoComplete="current-password" required /></label>
        {error && <p role="alert">{error}</p>}
        <button disabled={busy}>Entrar</button>
      </form>
    </main>
  );
}
