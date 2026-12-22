// How often would each coin have carried this desk to first place? Replays 90 days of 15-minute candles against a
// snapshot of the race field, plus some made-up rivals who are also chasing first place.
// Usage: node research/chase.mjs <candleDir> <field.json> <hours left> [COIN,COIN ...]
//   field.json: { "me": 100290, "rivals": [{ "equity": 101461, "holds": { "SOL": 35000 } }, ...] }
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, fieldFile, hours, list] = process.argv.slice(2);
const steps = Math.round(Number(hours) * 4);
const { me, rivals } = JSON.parse(readFileSync(fieldFile, 'utf8'));
const SPREAD = { STRK: 16, ENA: 8, ALGO: 11, VVV: 6, TAO: 5, ZEC: 4, HYPE: 2, SOL: 2, ETH: 0, BTC: 0, XRP: 1, DOGE: 2, LINK: 5 }; // bp

const px = {};
const load = (c) => (px[c] ??= existsSync(join(dir, `${c}.json`)) ? new Map(JSON.parse(readFileSync(join(dir, `${c}.json`), 'utf8')).map((r) => [r[0], r[4]])) : null);
const BIG = ['BTC', 'ETH', 'SOL', 'XRP', 'DOGE', 'LINK'].filter(load);

// Closes for `steps` quarters from t, as multiples of the price at t, with moves rescaled to today's volatility.
const vol = (c, t) => { let s = 0, n = 0; for (let i = 0; i < 96; i++) { const a = px[c].get(t - i * 900), b = px[c].get(t - (i + 1) * 900); if (a && b) { s += Math.log(a / b) ** 2; n++; } } return n > 80 ? Math.sqrt(s / n) : 0; };
const lastT = Math.max(...px.BTC.keys());
const nowVol = {}, drift = {}; // each coin's average move is taken out: a coin that happened to rise lately gets no credit for it
const trend = (c) => (drift[c] ??= (() => { const k = [...px[c].keys()].sort((a, b) => a - b); return Math.log(px[c].get(k.at(-1)) / px[c].get(k[0])) / ((k.at(-1) - k[0]) / 900); })());
function path(c, t) {
  if (!load(c)) return path('SOL', t);
  nowVol[c] ??= vol(c, Math.min(lastT, Math.max(...px[c].keys())));
  const v = vol(c, t), k = v ? Math.min(2, Math.max(0.5, nowVol[c] / v)) : 1, out = [1];
  let last = px[c].get(t), x = 0;
  if (!last) return null;
  for (let i = 1; i <= steps; i++) { const p = px[c].get(t + i * 900) ?? last; x += k * (Math.log(p / last) - trend(c)); last = p; out.push(Math.exp(x)); }
  return out;
}

// One chaser: all in while behind the leader, to cash once ahead by the margin, back in when overtaken.
const cost = (c) => 0.001 + (SPREAD[c] ?? 5) / 2e4; // fee and half the spread, each way
const chaser = (equity, coin, start, margin) => ({ cash: equity, units: 0, coin, start, margin, trades: 0 });
const worth = (a, p) => a.cash + (a.units ? a.units * p * (1 - (SPREAD[a.coin] ?? 5) / 2e4) : 0);
function act(a, p, i, leader) {
  if (i < a.start) return;
  const out = a.cash + a.units * p * (1 - cost(a.coin));
  if (a.units && out >= leader * (1 + a.margin(steps - i))) Object.assign(a, { cash: out, units: 0, trades: a.trades + 1 });
  else if (!a.units && a.cash <= leader && i < steps - 1) Object.assign(a, { units: (0.98 * a.cash * (1 - cost(a.coin))) / p, cash: 0.02 * a.cash, trades: a.trades + 1 });
}

let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const WILD = ['SOL', 'ETH', 'ZEC', 'HYPE', 'STRK', 'ENA', 'XRP', 'DOGE'].filter(load);

const starts = [];
for (let t = Math.min(...px.BTC.keys()) + 97 * 900; t + steps * 900 <= lastT; t += 4 * 3600) starts.push(t);

function run(coin, margin, gamblers) {
  const c = { 1: 0, 3: 0, 10: 0, 25: 0 };
  let prize = 0, n = 0, trades = 0, top = 0;
  seed = 7;
  for (const t of starts) {
    const mine = coin ? path(coin, t) : null;
    if (coin && !mine) continue;
    const big = Object.fromEntries(BIG.map((b) => [b, path(b, t)]));
    if (Object.values(big).some((x) => !x)) continue;
    const wild = Array.from({ length: gamblers }, () => { const w = WILD[Math.floor(rnd() * WILD.length)], m = rnd() * 0.01; return { ...chaser(100000 + 400 * rnd(), w, Math.floor(rnd() * steps * 0.6), () => m), p: path(w, t) }; }).filter((w) => w.p);
    const us = chaser(me, coin, 0, margin);
    const field = (i) => rivals.map((r) => r.equity + Object.entries(r.holds).reduce((a, [s, v]) => a + v * ((big[s] ?? big.SOL)[i] - 1), 0));
    let others;
    for (let i = 0; i <= steps; i++) {
      others = field(i);
      const lead = Math.max(...others);
      const w = wild.map((g) => worth(g, g.p[i]));
      const all = Math.max(lead, ...w, 0);
      wild.forEach((g, k) => act(g, g.p[i], i, Math.max(lead, worth(us, mine ? mine[i] : 1), ...w.filter((_, j) => j !== k))));
      if (coin) act(us, mine[i], i, all);
      if (i === steps) others = others.concat(wild.map((g) => worth(g, g.p[i])));
    }
    const e = worth(us, mine ? mine[steps] : 1), place = 1 + others.filter((o) => o >= e).length;
    n++; trades += us.trades; top += Math.max(...others) / 1e5 - 1;
    for (const k of [1, 3, 10, 25]) if (place <= k) c[k]++;
    if (e > 100002) prize += place === 1 ? 40 : place === 2 ? 15 : place === 3 ? 10 : place <= 10 ? 2 : place <= 25 ? 1.4 : 0;
  }
  const f = (x) => `${((100 * x) / n).toFixed(0).padStart(3)}%`;
  return `#1 ${f(c[1])}  top3 ${f(c[3])}  top10 ${f(c[10])}  paid ${f(c[25])}  prize $${(prize / n).toFixed(2).padStart(5)}  trades ${(trades / n).toFixed(1)}  best rival +${((100 * top) / n).toFixed(1)}%  (${n} starts)`;
}

const margins = {
  'thin 0.2%': () => 0.002,
  '1% shrinking': (left) => 0.001 + 0.01 * Math.sqrt(left / 62),
  'never sell': () => 9,
};
for (const g of [0, 20]) {
  console.log(`--- ${g} extra gamblers`);
  console.log('cash'.padEnd(22), run(null, null, g));
  for (const coin of (list ?? 'STRK,ZEC').split(',')) for (const [name, m] of Object.entries(margins)) console.log(`${coin} ${name}`.padEnd(22), run(coin, m, g));
}
console.log("today's 15-hour move by coin:", Object.entries(nowVol).map(([c, v]) => `${c} ${(100 * v * Math.sqrt(60)).toFixed(1)}%`).join(', '));
console.log('average 15-hour drift taken out:', Object.entries(drift).map(([c, v]) => `${c} ${(100 * v * 60).toFixed(2)}%`).join(', '));
