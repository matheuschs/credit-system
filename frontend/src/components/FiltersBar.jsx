import { Search } from 'lucide-react';
import SearchSelect from './SearchSelect.jsx';
import { pairs } from './options.js';

export const PRESETS = [['month', 'Este mês'], ['last', 'Mês passado'], ['3m', 'Últimos 3 meses'], ['12m', 'Últimos 12 meses'], ['custom', 'Escolher datas']];
export const iso = (d) => d.toLocaleDateString('en-CA');
export function range(preset) {
  const now = new Date(); const y = now.getFullYear(); const m = now.getMonth();
  if (preset === 'last') return [iso(new Date(y, m - 1, 1)), iso(new Date(y, m, 0))];
  if (preset === '3m') return [iso(new Date(y, m - 2, 1)), iso(now)];
  if (preset === '12m') return [iso(new Date(y, m - 11, 1)), iso(now)];
  return [iso(new Date(y, m, 1)), iso(now)];
}

export default function FiltersBar({ search, onSearch, placeholder, srLabel, preset, onPreset, dates, onDates, children, onClear }) {
  return (
    <div className="filters">
      <label className="search"><span className="sr">{srLabel}</span>
        <Search size={18} aria-hidden="true" />
        <input type="search" placeholder={placeholder} value={search} onChange={(e) => onSearch(e.target.value)} />
      </label>
      {preset && (
        <>
          <label>Período
            <SearchSelect value={preset} onChange={(e) => onPreset(e.target.value)} options={pairs(Object.fromEntries(PRESETS))} />
          </label>
          {preset === 'custom' && (
            <>
              <label>De<input type="date" value={dates[0]} onChange={(e) => onDates([e.target.value, dates[1]])} /></label>
              <label>Até<input type="date" value={dates[1]} onChange={(e) => onDates([dates[0], e.target.value])} /></label>
            </>
          )}
        </>
      )}
      {children}
      <button type="button" className="clear" onClick={onClear}>Limpar filtros</button>
    </div>
  );
}
