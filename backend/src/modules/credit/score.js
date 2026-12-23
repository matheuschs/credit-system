// Score do cliente (0 a 100), calculado sempre a partir do histórico. Todas as regras estão aqui.
export const RULES = {
  tolerance: 2,                           // dias de atraso sem perder pontos
  weights: [[2, 1], [7, 0.7], [30, 0.4]], // [até X dias depois do vencimento, peso do valor pago]; depois disso, 0
  bonusMax: 10,                           // pontos extras por parcela paga adiantada
  bonusFactor: 50,                        // bônus = (adiantado / valor da parcela) x 50, até o máximo
  penalty: 10,                            // pontos perdidos a cada mudança de vencimento
};

const cents = (v) => Math.round(Number(v ?? 0) * 100);
const day = (s) => Date.parse(`${s}T00:00:00Z`) / 86400000;
const weight = (late) => (RULES.weights.find(([max]) => late <= max) ?? [0, 0])[1];

export const band = (score) => (score >= 80 ? 'EXCELLENT' : score >= 60 ? 'GOOD' : score >= 40 ? 'WARNING' : 'RISK');

// i = { amount, due: 'AAAA-MM-DD', changes, pays: [{ day, credited }] }
export function installmentPoints(i, today) {
  const amount = cents(i.amount);
  let credited = 0; let base = 0; let early = 0;
  const monthStart = `${i.due.slice(0, 7)}-01`;
  for (const p of i.pays) {
    const take = Math.min(cents(p.credited), amount - credited);
    if (take <= 0) continue;
    credited += take;
    base += take * weight(day(p.day) - day(i.due));
    if (p.day < monthStart) early += take; // pago antes do mês do vencimento
  }
  return {
    evaluated: credited >= amount || day(today) > day(i.due) + RULES.tolerance,
    paid: credited > 0,
    base: (base / amount) * 100,
    bonus: Math.min(RULES.bonusMax, (early / amount) * RULES.bonusFactor),
    penalty: RULES.penalty * i.changes,
  };
}

// O histórico começa na primeira parcela paga; só contam parcelas já avaliadas (quitadas ou fora da tolerância).
export function customerScore(installments, today) {
  const all = installments.map((i) => ({ i, ...installmentPoints(i, today) }));
  const first = all.filter((x) => x.paid).map((x) => x.i.due).sort()[0];
  if (!first) return { score: null, counted: 0, items: [] };
  const window = all.filter((x) => x.i.due >= first);
  const evaluated = window.filter((x) => x.evaluated);
  if (!evaluated.length) return { score: null, counted: 0, items: [] };
  const bonus = Math.min(window.reduce((s, x) => s + x.bonus, 0), RULES.bonusMax * evaluated.length);
  const total = evaluated.reduce((s, x) => s + x.base, 0) + bonus - evaluated.reduce((s, x) => s + x.penalty, 0);
  const score = Math.min(100, Math.max(0, Math.round(total / evaluated.length)));
  return {
    score, band: band(score), counted: evaluated.length,
    items: window.map((x) => ({
      id: x.i.id, sale_id: x.i.sale_id, number: x.i.number, due_date: x.i.due, evaluated: x.evaluated,
      points: Math.round((x.evaluated ? x.base : 0) + x.bonus - x.penalty),
    })),
  };
}
