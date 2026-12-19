const LABELS = { EXCELLENT: 'Excelente', GOOD: 'Bom', WARNING: 'Atenção', RISK: 'Risco' };
const COLORS = { EXCELLENT: '#0f8a5f', GOOD: '#6a9a00', WARNING: '#d99100', RISK: '#c0392b' };

// anel de 0 a 100; o arco se enche conforme o score
export default function ScoreRing({ score, band, size = 56, label = false }) {
  const r = 22;
  const full = 2 * Math.PI * r;
  const empty = score == null;
  const text = empty ? 'Sem histórico' : `Score ${score}, ${LABELS[band]}`;
  return (
    <span className="ring" role="img" aria-label={text} title={text}>
      <svg width={size} height={size} viewBox="0 0 56 56" aria-hidden="true">
        <circle cx="28" cy="28" r={r} fill="none" style={{ stroke: 'var(--ring-track)' }} strokeWidth="6" strokeDasharray={empty ? '3 5' : undefined} />
        {!empty && score > 0 && (
          <circle cx="28" cy="28" r={r} fill="none" stroke={COLORS[band]} strokeWidth="6" strokeLinecap="round"
            strokeDasharray={`${(full * score) / 100} ${full}`} transform="rotate(-90 28 28)" />
        )}
        <text x="28" y="33" textAnchor="middle" fontSize="16" fontWeight="700" style={{ fill: 'var(--ink)' }}>{empty ? '–' : score}</text>
      </svg>
      {label && <span className="ring-label">{empty ? 'Sem histórico' : LABELS[band]}</span>}
    </span>
  );
}
