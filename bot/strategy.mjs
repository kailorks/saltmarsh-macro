// The whole decision, as pure functions: no clock, no network.
//
// The prize depends on place, the money is paper, and nobody here can forecast a coin. So: hold a basket of jumpy coins
// while behind, go to cash on reaching 10th on predicted.gg's crypto board, and get back in only after falling to 15th.

export const FEE = 0.001; // per side, maker or taker
export const RACE = { from: Date.parse('2026-12-21T21:15:00Z'), to: Date.parse('2026-12-22T21:15:00Z') };

export const DEFAULTS = {
  stopAt: 10, // this place or better: sell and stop trading
  resumeAt: 15, // stopped, and down to this place or worse: trade again
  longShot: 0.15, // but stay in cash when the odds of getting back to stopAt are below this
};

/** One price series for equal parts of several coins, all bought at the first close. */
export function blend(series) {
  const n = Math.min(...series.map((s) => s.length));
  const tails = series.map((s) => s.slice(-n));
  return Array.from({ length: n }, (_, i) => tails.reduce((a, s) => a + s[i] / s[0], 0) / tails.length);
}

/**
 * How often these prices have moved by `need` at some point within the hours left, going by hourly closes. Moves up and
 * moves down are counted alike and averaged, so coins that have been rising lately get no credit for it.
 */
export function odds(closes, need, hoursLeft) {
  if (hoursLeft <= 0) return 0;
  const span = Math.max(1, Math.round(hoursLeft));
  const x = Math.log(1 + need * Math.sqrt(Math.max(1, 1 / hoursLeft))); // under an hour: a longer way to go in one candle
  let hits = 0, n = 0;
  for (let i = 0; i + span < closes.length; i++, n++) {
    const path = closes.slice(i + 1, i + 1 + span).map((c) => Math.log(c / closes[i]));
    hits += (Math.max(...path) >= x) + (Math.min(...path) <= -x);
  }
  return n ? hits / (2 * n) : 0;
}

/** Our place among the other bots' returns. */
export const placeOf = (ret, others) => 1 + others.filter((r) => r > ret).length;

/** The return to beat for a place, or null when the field is too small to need one. */
export const returnFor = (place, others) => [...others].sort((a, b) => b - a)[place - 1] ?? null;

/** Which way to lean: 'in' (all in the basket) or 'out' (all in cash). `place` is what is left after paying to get out. */
export function lean({ place, was, chance }, p = DEFAULTS) {
  if (was === 'in') return place <= p.stopAt ? 'out' : 'in';
  return place >= p.resumeAt && chance >= p.longShot ? 'in' : 'out';
}
