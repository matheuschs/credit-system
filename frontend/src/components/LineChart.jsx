import { useState } from 'react';

const W = 720; const H = 280; const L = 70; const R = 16; const T = 14; const B = 32;
const compact = (n) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 });
const money = (n) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function niceMax(max) {
  if (max <= 0) return 100;
  const p = 10 ** Math.floor(Math.log10(max));
  const f = max / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

// curva suave que não passa da área do gráfico
function smooth(points) {
  const clamp = (y) => Math.min(H - B, Math.max(T, y));
  let d = `M${points[0][0]},${points[0][1]}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] ?? points[i]; const p1 = points[i]; const p2 = points[i + 1]; const p3 = points[i + 2] ?? p2;
    d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${clamp(p1[1] + (p2[1] - p0[1]) / 6)} ${p2[0] - (p3[0] - p1[0]) / 6},${clamp(p2[1] - (p3[1] - p1[1]) / 6)} ${p2[0]},${p2[1]}`;
  }
  return d;
}

// rows: [{ month: 'AAAA-MM', ...valores }], lines: [{ key, label, color }]
export default function LineChart({ rows, lines, title }) {
  const [hidden, setHidden] = useState(new Set());
  const shown = lines.filter((l) => !hidden.has(l.key));
  const max = niceMax(Math.max(0, ...rows.flatMap((r) => shown.map((l) => Number(r[l.key])))));
  const x = (i) => (rows.length === 1 ? (L + W - R) / 2 : L + (i * (W - L - R)) / (rows.length - 1));
  const y = (v) => T + (1 - v / max) * (H - T - B);
  const month = (m) => new Date(`${m}-01T12:00:00`).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
  const toggle = (key) => setHidden((h) => { const n = new Set(h); if (n.has(key)) n.delete(key); else n.add(key); return n; });

  return (
    <div className="chart">
      <div className="legend">
        {lines.map((l) => (
          <button key={l.key} type="button" className="chip" aria-pressed={!hidden.has(l.key)} onClick={() => toggle(l.key)}>
            <span className="dot" style={{ background: l.color }} />{l.label}
          </button>
        ))}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title}>
        <defs>
          <linearGradient id="area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" style={{ stopColor: shown[0]?.color ?? 'var(--s1)' }} stopOpacity=".18" />
            <stop offset="100%" style={{ stopColor: shown[0]?.color ?? 'var(--s1)' }} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 1, 2, 3, 4].map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y((max * t) / 4)} y2={y((max * t) / 4)} style={{ stroke: 'var(--grid)' }} />
            <text x={L - 10} y={y((max * t) / 4) + 4} textAnchor="end" fontSize="12" style={{ fill: 'var(--muted)' }}>{compact((max * t) / 4)}</text>
          </g>
        ))}
        {rows.map((r, i) => <text key={r.month} x={x(i)} y={H - 8} textAnchor="middle" fontSize="12" style={{ fill: 'var(--muted)' }}>{month(r.month)}</text>)}
        {shown.length > 0 && rows.length > 1 && (
          <path d={`${smooth(rows.map((r, i) => [x(i), y(Number(r[shown[0].key]))]))} L${x(rows.length - 1)},${H - B} L${x(0)},${H - B} Z`} fill="url(#area)" />
        )}
        {shown.map((l) => (
          <g key={l.key}>
            {rows.length > 1 && <path d={smooth(rows.map((r, i) => [x(i), y(Number(r[l.key]))]))} fill="none" style={{ stroke: l.color }} strokeWidth="2.5" strokeLinecap="round" />}
            {rows.map((r, i) => (
              <circle key={r.month} cx={x(i)} cy={y(Number(r[l.key]))} r="4" style={{ fill: 'var(--surface)', stroke: l.color }} strokeWidth="2.5">
                <title>{`${l.label}, ${month(r.month)}: ${money(Number(r[l.key]))}`}</title>
              </circle>
            ))}
          </g>
        ))}
      </svg>
    </div>
  );
}
