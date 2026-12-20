import { ArrowDownRight, ArrowUpRight } from 'lucide-react';

export default function Delta({ now, before, goodWhenUp }) {
  if (!(before > 0)) return <span className="delta">Sem dados no período anterior</span>;
  const pct = Math.round(((now - before) / before) * 100);
  const up = pct >= 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return <span className={`delta ${up === goodWhenUp ? 'good' : 'bad'}`}><Icon size={14} aria-hidden="true" /> {up ? '+' : ''}{pct}% em relação ao período anterior</span>;
}
