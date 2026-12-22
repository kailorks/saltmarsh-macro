// What a long-only basket did over the next 20 hours, grouped by how bitcoin moved before it.
// Usage: node research/after-drop.mjs <dataDir>
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
const px = {};
for (const f of readdirSync(dir)) px[f.slice(0, -5)] = new Map(JSON.parse(readFileSync(join(dir, f))).map((r) => [r[0], r[2]]));
const T = [...px.BTC.keys()];
const at = (c, i) => px[c].get(T[i]);
const ret = (c, a, b) => at(c, b) / at(c, a) - 1;
const baskets = { BTC: ['BTC'], majors: ['BTC', 'ETH', 'SOL'], wide: Object.keys(px).filter((c) => c !== 'PAXG') };
const stat = (xs) => {
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
  return `${(100 * m).toFixed(2).padStart(6)}% sd ${(100 * sd).toFixed(1)} up ${(100 * xs.filter((x) => x > 0.0024).length / xs.length).toFixed(0)}% n ${xs.length}`;
};
const groups = {
  'every hour': () => true,
  'every day 01:00': (i) => new Date(T[i] * 1000).getUTCHours() === 1,
  'BTC 48h < -3%': (i) => ret('BTC', i - 48, i) < -0.03,
  'BTC 48h -3..-6%, 6h > 0': (i) => ret('BTC', i - 48, i) < -0.03 && ret('BTC', i - 48, i) > -0.06 && ret('BTC', i - 6, i) > 0,
  'BTC 48h < -3%, 01:00 only': (i) => ret('BTC', i - 48, i) < -0.03 && new Date(T[i] * 1000).getUTCHours() === 1,
  'BTC 24h < -1.5%': (i) => ret('BTC', i - 24, i) < -0.015,
  'BTC 48h > 3%': (i) => ret('BTC', i - 48, i) > 0.03,
};
for (const [name, test] of Object.entries(groups)) {
  const idx = [];
  for (let i = 48; i + 20 < T.length; i++) if (test(i)) idx.push(i);
  console.log(name);
  for (const [b, coins] of Object.entries(baskets)) {
    const xs = idx.map((i) => { const r = coins.map((c) => ret(c, i, i + 20)).filter(Number.isFinite); return r.reduce((a, x) => a + x, 0) / r.length; });
    const cut = xs.length >> 1;
    console.log(`  ${b.padEnd(7)} ${stat(xs)} | halves ${stat(xs.slice(0, cut))} | ${stat(xs.slice(cut))}`);
  }
}
