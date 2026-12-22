// Pulls hourly candles from Coinbase's public API (180 days) for the coins predicted.gg lists.
// Usage: node research/fetch.mjs <outDir> [days]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const outDir = process.argv[2];
const days = Number(process.argv[3] ?? 180);
const coins = 'BTC ETH SOL XRP DOGE ADA AVAX LINK LTC NEAR SUI AAVE UNI XLM HYPE TAO ZEC INJ ENA ALGO PEPE TRX PAXG'.split(' ');
mkdirSync(outDir, { recursive: true });
const HOUR = 3600;
const end = Math.floor(Date.now() / 1000 / HOUR) * HOUR;

for (const coin of coins) {
  const rows = new Map();
  for (let to = end; to > end - days * 24 * HOUR; to -= 300 * HOUR) {
    const from = to - 299 * HOUR;
    const url = `https://api.exchange.coinbase.com/products/${coin}-USD/candles?granularity=3600`
      + `&start=${new Date(from * 1000).toISOString()}&end=${new Date(to * 1000).toISOString()}`;
    const res = await fetch(url, { headers: { 'user-agent': 'candle-fetch' } });
    if (!res.ok) break;
    for (const [t, , , open, close] of await res.json()) rows.set(t, [t, open, close]);
    await new Promise((r) => setTimeout(r, 120));
  }
  const list = [...rows.values()].sort((a, b) => a[0] - b[0]);
  if (list.length > 1000) writeFileSync(join(outDir, `${coin}.json`), JSON.stringify(list));
  console.log(coin, list.length);
}
