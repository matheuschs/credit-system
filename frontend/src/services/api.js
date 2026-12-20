// Por padrão usa /api (proxy do Vite no dev e rewrite da Vercel em produção).
// Se quiser chamar a API em outro domínio, defina VITE_API_URL na build do frontend.
const API_BASE = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '');

export async function api(path, { method = 'GET', body, key } = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    credentials: 'include',
    headers: { ...(body && { 'Content-Type': 'application/json' }), ...(key && { 'Idempotency-Key': key }) },
    body: body && JSON.stringify(body),
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(data?.error ?? 'Não foi possível falar com o servidor'), { status: res.status });
  return data;
}
