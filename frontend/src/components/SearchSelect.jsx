import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Campo de escolha pesquisável; mantém um <select> nativo oculto para validação e FormData.
export default function SearchSelect({
  name, value, defaultValue = '', onChange, options = [], placeholder = 'Escolha…',
  searchPlaceholder = 'Buscar…', clearLabel = '', required, disabled,
}) {
  const [selected, setSelected] = useState(value ?? defaultValue);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const ref = useRef(null);

  useEffect(() => { if (value !== undefined) setSelected(value); }, [value]);
  useEffect(() => {
    if (!open) return;
    const outside = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', outside);
    return () => document.removeEventListener('mousedown', outside);
  }, [open]);

  const filtered = useMemo(() => options.filter((o) =>
    !query || norm(`${o.keywords ?? ''} ${typeof o.label === 'string' ? o.label : ''}`).includes(norm(query))), [options, query]);
  const current = options.find((o) => String(o.value) === String(selected));

  function pick(option) {
    setSelected(String(option.value ?? ''));
    setQuery('');
    setOpen(false);
    onChange?.({ target: { name, value: String(option.value ?? '') } });
  }
  function keys(e) {
    if (e.key === 'Escape') { setOpen(false); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, filtered.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    if (e.key === 'Enter' && filtered[active]) { e.preventDefault(); pick(filtered[active]); }
  }

  return (
    <div className="search-select" ref={ref}>
      <select className="sr-select" name={name} value={selected} required={required} disabled={disabled}
        tabIndex={-1} aria-hidden="true" onChange={() => {}}>
        <option value="">{placeholder}</option>
        {options.map((o) => <option key={o.value} value={o.value}>{typeof o.label === 'string' ? o.label : o.keywords}</option>)}
      </select>
      <button type="button" className={`ss-trigger${open ? ' open' : ''}`} disabled={disabled}
        aria-expanded={open} onClick={() => { setOpen(!open); setQuery(''); setActive(0); }}>
        <span className={current ? undefined : 'placeholder'}>{current?.label ?? placeholder}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <div className="ss-panel">
          <div className="ss-search">
            <Search size={16} aria-hidden="true" />
            <input type="search" autoFocus placeholder={searchPlaceholder} value={query}
              onChange={(e) => { setQuery(e.target.value); setActive(0); }} onKeyDown={keys} />
          </div>
          <ul className="ss-list" role="listbox">
            {clearLabel && <li><button type="button" onClick={() => pick({ value: '' })}>{clearLabel}</button></li>}
            {filtered.map((o, i) => (
              <li key={o.value}>
                <button type="button" aria-selected={String(o.value) === String(selected)}
                  className={i === active ? 'active' : undefined}
                  onMouseEnter={() => setActive(i)} onClick={() => pick(o)}>{o.label}</button>
              </li>
            ))}
            {!filtered.length && <li className="ss-empty">Nenhum resultado para “{query}”</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
