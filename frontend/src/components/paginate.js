export const PAGE_SIZE = 10;

// paginação local para listas que o backend ainda devolve inteiras
export function paginate(rows, page, size = PAGE_SIZE) {
  const count = rows.length;
  const pages = Math.max(1, Math.ceil(count / size));
  const current = Math.min(Math.max(1, page), pages);
  return { rows: rows.slice((current - 1) * size, current * size), count, page: current, size };
}
