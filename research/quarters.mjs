// Pulls 15-minute candles (open, high, low, close) from Coinbase's public API.
// Usage: node research/quarters.mjs <outDir> <days> COIN COIN ...
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [outDir, days, ...coins] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const STEP = 900;
const end = Math.floor(Date.now() / 1000 / STEP) * STEP;

for (const coin of coins) {
  const rows = new Map();
  for (let to = end; to > end - days * 86400; to -= 300 * STEP) {
    const url = `https://api.exchange.coinbase.com/products/${coin}-USD/candles?granularity=${STEP}`
      + `&start=${new Date((to - 299 * STEP) * 1000).toISOString()}&end=${new Date(to * 1000).toISOString()}`;
    let res;
    for (let tries = 0; tries < 5; tries++) {
      res = await fetch(url, { headers: { 'user-agent': 'candle-fetch' } }).catch(() => null);
      if (res?.ok || res?.status === 404) break;
      await new Promise((r) => setTimeout(r, 1500));
    }
    if (!res?.ok) break;
    for (const [t, low, high, open, close] of await res.json()) rows.set(t, [t, open, high, low, close]);
    await new Promise((r) => setTimeout(r, 60));
  }
  const list = [...rows.values()].sort((a, b) => a[0] - b[0]);
  if (list.length) writeFileSync(join(outDir, `${coin}.json`), JSON.stringify(list));
  console.log(coin, list.length);
}
