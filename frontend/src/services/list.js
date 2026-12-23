// aceita tanto a resposta nova ({rows,count,page_size}) quanto a antiga (array)
export function asPage(res, size = 10) {
  if (Array.isArray(res)) return { rows: res, count: res.length, page_size: size };
  const rows = Array.isArray(res?.rows) ? res.rows : [];
  return {
    rows,
    count: Number.isFinite(res?.count) ? res.count : rows.length,
    page_size: Number.isFinite(res?.page_size) ? res.page_size : size,
  };
}
