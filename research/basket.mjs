// How far do single coins and equal-part baskets move within a few hours? Kraken's last 30 days of hourly closes.
// Usage: node research/basket.mjs <hours left> <needed move, e.g. 0.0095> COIN[+COIN...] ...
import { blend, odds } from '../bot/strategy.mjs';
import { hourlyCloses } from '../bot/venue.mjs';

const [hours, need, ...sets] = process.argv.slice(2);
const span = Number(hours);
const closes = {};
for (const coin of new Set(sets.flatMap((s) => s.split('+')))) {
  closes[coin] = await hourlyCloses(`${coin}-USD`);
  await new Promise((r) => setTimeout(r, 1100)); // Kraken's public limit
}
for (const set of sets) {
  const line = blend(set.split('+').map((c) => closes[c]));
  const moves = line.slice(span).map((p, i) => p / line[i] - 1);
  const typical = Math.sqrt(moves.reduce((a, m) => a + m * m, 0) / moves.length);
  console.log(`${set}: gets there ${(100 * odds(line, Number(need), span)).toFixed(0)}%, typical move ${(100 * typical).toFixed(1)}%, worst ${(100 * Math.min(...moves)).toFixed(1)}%`);
}
