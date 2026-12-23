// Datas sempre no fuso da loja, alinhadas ao STORE_TIMEZONE do backend
let storeTz = 'America/Sao_Paulo';
export const setStoreTimezone = (tz) => { if (typeof tz === 'string' && tz.trim()) storeTz = tz.trim(); };

function formatter(locale, options) {
  try { return new Intl.DateTimeFormat(locale, { timeZone: storeTz, ...options }); }
  catch { storeTz = 'America/Sao_Paulo'; return new Intl.DateTimeFormat(locale, { timeZone: storeTz, ...options }); }
}
function safeDate(value) {
  const d = value ? new Date(value) : new Date();
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

export const today = () => {
  try { return formatter('en-CA').format(new Date()); }
  catch { return new Date().toISOString().slice(0, 10); }
};
export const dayOf = (value) => value ? todayOf(safeDate(value)) : '';
const todayOf = (date) => {
  try { return formatter('en-CA').format(date); }
  catch { return date.toISOString().slice(0, 10); }
};
export const dateBR = (value) => value ? formatter('pt-BR').format(safeDate(value)) : '—';
export const dateTimeBR = (value) => value
  ? formatter('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(safeDate(value))
  : '—';
export const plusDays = (days) => {
  const [y, m, d] = today().split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};
