// Replays strategy.mjs over hourly candles: one race from every hour of the sample, starting in cash.
// Races overlap, so read the two halves, not the race count, as the evidence.
// Usage: node research/backtest.mjs <dataDir> '<json overrides>' ...
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULTS, basket, exitReason } from '../bot/strategy.mjs';

const COST = 0.0013; // each way: 10 bp fee plus 3 bp of spread
const COINS = 'BTC ETH SOL XRP DOGE LINK SUI AAVE HYPE ZEC'.split(' ');
const [dir, ...sets] = process.argv.slice(2);
const px = {};
for (const f of readdirSync(dir)) px[f.slice(0, -5)] = new Map(JSON.parse(readFileSync(join(dir, f))).map((r) => [r[0], r[2]]));
const T = [...px.BTC.keys()];
const series = Object.fromEntries(COINS.map((c) => { let last; return [c, T.map((t) => (last = px[c].get(t) ?? last))]; }));

function race(i0, p) {
  const w = basket(Object.fromEntries(COINS.map((c) => [c, series[c].slice(i0 - p.volHours, i0 + 1)])), p);
  let best = 0;
  for (let h = 1; ; h++) {
    let gain = -p.gross * COST;
    for (const c in w) gain += w[c] * (series[c][i0 + h] / series[c][i0] - 1);
    best = Math.max(best, gain);
    const why = exitReason({ gain, best, hoursHeld: h }, p);
    if (why) return { r: gain - p.gross * COST, why };
  }
}

const pct = (xs, f) => `${((100 * xs.filter(f).length) / xs.length).toFixed(0)}%`;
const bp = (xs) => ((1e4 * xs.reduce((a, b) => a + b, 0)) / xs.length).toFixed(1).padStart(6);
for (const raw of sets.length ? sets : ['{}']) {
  const p = { ...DEFAULTS, ...JSON.parse(raw) };
  for (const [name, test] of [['all', () => true], ['BTC 48h<-3%', (i) => series.BTC[i] / series.BTC[i - 48] < 0.97]]) {
    const out = [];
    for (let i = 72; i + p.hours < T.length; i++) if (test(i)) out.push(race(i, p));
    const r = out.map((o) => o.r), n = r.length >> 1;
    console.log(`${raw.padEnd(44)} ${name.padEnd(12)} mean${bp(r)}bp (${bp(r.slice(0, n))},${bp(r.slice(n))}) up ${pct(r, (x) => x > 0)} >0.3% ${pct(r, (x) => x > 0.003)} >1% ${pct(r, (x) => x > 0.01)} worst ${(100 * Math.min(...r)).toFixed(1)}% exits ${['stop', 'ratchet', 'time'].map((k) => `${k} ${pct(out, (o) => o.why === k)}`).join(' ')}`);
  }
}
