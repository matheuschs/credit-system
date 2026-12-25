// converte listas de registros ou mapas em opções para SearchSelect
export const opt = (list, label = 'name', keywords = () => '') => (list ?? []).map((item) => ({
  value: item.id,
  label: typeof label === 'function' ? label(item) : item[label],
  keywords: typeof keywords === 'function' ? keywords(item) : item[keywords] ?? '',
}));
export const pairs = (obj) => Object.entries(obj).map(([value, label]) => ({ value, label }));
