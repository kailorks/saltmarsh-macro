// The whole decision, as pure functions: no clock, no network. The live bot and the backtest both call this file.
//
// The momentum version of this file lost 13 bp a day over 180 days, so it was thrown away. What is left makes no
// forecast: buy one wide basket once, pay the fee twice, and decide only how the day may end.

export const DEFAULTS = {
  gross: 0.6, // share of equity invested
  stop: 0.012, // all to cash after losing this share of the opening equity
  arm: 0.006, // a gain this large starts the ratchet
  giveBack: 0.4, // then all to cash after handing back this share of the best gain
  hours: 12, // all to cash after this long, whatever happened
  volHours: 48, // hours of returns behind each coin's volatility
};

/** Root mean square hourly return over the last n hours. */
export function volatility(closes, n) {
  const xs = closes.slice(-n - 1);
  if (xs.length < n + 1) return null;
  let sum = 0;
  for (let i = 1; i < xs.length; i++) sum += Math.log(xs[i] / xs[i - 1]) ** 2;
  return Math.sqrt(sum / n);
}

/** Basket weights (share of equity): quieter coins get more, so no single coin decides the day. */
export function basket(history, p = DEFAULTS) {
  const inverse = {};
  for (const [symbol, closes] of Object.entries(history)) {
    const vol = volatility(closes, p.volHours);
    if (vol > 0) inverse[symbol] = 1 / vol;
  }
  const total = Object.values(inverse).reduce((a, b) => a + b, 0);
  return Object.fromEntries(Object.entries(inverse).map(([s, x]) => [s, (p.gross * x) / total]));
}

/** Why everything should go to cash now, or null to keep holding. Gains are shares of the opening equity. */
export function exitReason({ gain, best, hoursHeld }, p = DEFAULTS) {
  if (gain <= -p.stop) return 'stop';
  if (best >= p.arm && gain <= best * (1 - p.giveBack)) return 'ratchet';
  if (hoursHeld >= p.hours) return 'time';
  return null;
}
