const LABELS = { EXCELLENT: 'Excelente', GOOD: 'Bom', WARNING: 'Atenção', RISK: 'Risco' };

export default function ScoreBadge({ score, band }) {
  if (score == null) return <span className="score none" title="O score começa quando o cliente paga a primeira parcela">Sem histórico</span>;
  return <span className={`score ${band.toLowerCase()}`}><b>{score}</b> {LABELS[band]}</span>;
}
