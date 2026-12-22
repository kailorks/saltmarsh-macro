// The whole decision, as pure functions: no clock, no network.
//
// Only first place pays well, the money is paper, and nobody here can forecast a coin. So this is a chase, not an
// investment: hold one very jumpy coin while behind the leader, go to cash once clearly ahead, get back in if overtaken.

export const FEE = 0.001; // per side, maker or taker
export const RACE = { from: Date.parse('2026-12-21T21:15:00Z'), to: Date.parse('2026-12-22T21:15:00Z') };

export const DEFAULTS = {
  lead: 0.001, // the lead worth banking with no time left, as a share of the leader's equity
  leadPerRaceLeft: 0.01, // and this much more with 15.5 hours left, shrinking with the square root of time
  longShot: 0.15, // in cash and overtaken: stay there when the odds of getting back in front are below this
};

/** The bounty's score: annualized MPPM, gamma 10, over the race's UTC days. */
export function raceScore(splits) {
  const g = splits.map((s) => ((1 + Number(s.return)) / (1 + Number(s.rf))) ** -9);
  return (-365 / 9) * Math.log(g.reduce((a, b) => a + b, 0) / g.length);
}

/** The equity we would need right now to have this score, given our own days so far (the last one still running). */
export function equityFor(score, splits) {
  const last = splits.at(-1);
  const before = splits.slice(0, -1).reduce((a, s) => a + ((1 + Number(s.return)) / (1 + Number(s.rf))) ** -9, 0);
  const g = splits.length * Math.exp((-9 * score) / 365) - before;
  return g > 0 ? Number(last.open_equity) * (1 + Number(last.rf)) * g ** (-1 / 9) : Infinity;
}

/** The lead that is worth banking with this many hours to go. */
export const margin = (hoursLeft, p = DEFAULTS) => p.lead + p.leadPerRaceLeft * Math.sqrt(Math.max(0, hoursLeft) / 15.5);

/**
 * How often this coin has moved by `need` at some point within the hours left, going by its hourly closes. Moves up and
 * moves down are counted alike and averaged, so a coin that has been rising lately gets no credit for it.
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

/** The coin with the best odds of covering the gap, its own round-trip cost included. */
export const pick = (coins, gap, hoursLeft) => coins
  .map((c) => ({ ...c, odds: odds(c.closes, gap + c.cost, hoursLeft) }))
  .sort((a, b) => b.odds - a.odds)[0] ?? null;

/** Which way to lean: 'in' (all in the coin) or 'out' (all in cash). `ours` is what is left after paying to get out. */
export function lean({ ours, target, was, hoursLeft, chance }, p = DEFAULTS) {
  const lead = ours / target - 1;
  if (was === 'in') return lead >= margin(hoursLeft, p) ? 'out' : 'in';
  return lead > 0 || chance < p.longShot ? 'out' : 'in';
}
