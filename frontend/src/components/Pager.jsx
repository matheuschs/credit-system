import { ChevronLeft, ChevronRight } from 'lucide-react';

export default function Pager({ page, count, size, shown, noun, onPage }) {
  const pages = Math.max(1, Math.ceil(count / size));
  return (
    <div className="pager">
      <span>Mostrando {shown} de {count} {noun}</span>
      <div className="pager-nav">
        <button type="button" aria-label="Página anterior" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft size={16} aria-hidden="true" /></button>
        <span className="page-now">{page}</span>
        {pages > 1 && <span className="page-of">de {pages}</span>}
        <button type="button" aria-label="Próxima página" disabled={page >= pages} onClick={() => onPage(page + 1)}><ChevronRight size={16} aria-hidden="true" /></button>
      </div>
    </div>
  );
}
