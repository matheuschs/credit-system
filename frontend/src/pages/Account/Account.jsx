import { useState } from 'react';
import { api } from '../../services/api.js';

export default function Account({ onChanged }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    const { current, next } = Object.fromEntries(new FormData(event.target));
    setBusy(true);
    setError('');
    try {
      await api('/auth/password', { method: 'POST', body: { current, next } });
      onChanged(); // a troca encerra as sessões: volta para o login
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  return (
    <>
      <h1>Minha senha</h1>
      <p className="note">Depois de trocar, você entra de novo com a senha nova.</p>
      {error && <p role="alert">{error}</p>}
      <form onSubmit={submit} className="narrow">
        <label>Senha atual<input name="current" type="password" autoComplete="current-password" required /></label>
        <label>Nova senha (mínimo 8 caracteres)<input name="next" type="password" minLength="8" autoComplete="new-password" required /></label>
        <button disabled={busy}>Trocar senha</button>
      </form>
    </>
  );
}
