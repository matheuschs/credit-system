import { useRef, useState } from 'react';
import { api } from '../services/api.js';

const uuid = () => '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) =>
  (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));

export function useSend(onDone) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef({});

  async function send(path, body) {
    setBusy(true);
    setError('');
    // sem resposta do servidor, a mesma chave é reaproveitada e a operação não duplica
    const signature = path + JSON.stringify(body);
    pending.current[signature] ??= uuid();
    try {
      await api(path, { method: 'POST', body, key: pending.current[signature] });
      delete pending.current[signature];
      // a escrita já aconteceu: falha ao recarregar não pode fazer o chamador tratar como erro
      try { await onDone(); } catch (e) { setError(e.message); }
      return true;
    } catch (e) {
      if (e.status < 500) delete pending.current[signature];
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  // para formulários: envia os campos e limpa só se der certo
  const submit = (path, fixedBody, after) => async (event) => {
    event.preventDefault();
    const form = event.target;
    if (await send(path, fixedBody ?? Object.fromEntries(new FormData(form)))) { form.reset(); after?.(); }
  };

  return { send, submit, error, setError, busy };
}
