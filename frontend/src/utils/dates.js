// Datas sempre no fuso da loja, alinhadas ao STORE_TIMEZONE do backend
let storeTz = 'America/Sao_Paulo';
export const setStoreTimezone = (tz) => { if (tz) storeTz = tz; };

export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: storeTz }).format(new Date());
export const dayOf = (value) => value
  ? new Intl.DateTimeFormat('en-CA', { timeZone: storeTz }).format(new Date(value))
  : '';
export const dateBR = (value) => value
  ? new Intl.DateTimeFormat('pt-BR', { timeZone: storeTz }).format(new Date(value))
  : '—';
export const dateTimeBR = (value) => value
  ? new Intl.DateTimeFormat('pt-BR', { timeZone: storeTz, dateStyle: 'short', timeStyle: 'short' }).format(new Date(value))
  : '—';
export const plusDays = (days) => {
  const [y, m, d] = today().split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};
