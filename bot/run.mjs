// Live loop. Usage: node bot/run.mjs <private dir> <first 8 hex of the submitted commit>
// The private directory holds agent.json (with api_key), instruments.json, and the desk's own state. It is never in the repo.
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { step } from './desk.mjs';
import { board } from './board.mjs';
import { FEE, RACE } from './strategy.mjs';
import { touches } from './touch.mjs';
import { client, hourlyCloses } from './venue.mjs';

const COINS = ['STRK-USD', 'VVV-USD', 'ZEC-USD', 'ALGO-USD', 'ENA-USD', 'HYPE-USD']; // jumpy, and with enough on show to trade
const DAYS = 14 * 24; // hours of closes the odds are counted from
const [dir, commit8] = process.argv.slice(2);
if (!/^[0-9a-f]{8}$/.test(commit8 ?? '')) throw new Error('need the first 8 hex characters of the submitted commit');

// One desk at a time: a second copy cannot take the port and stops here.
await new Promise((ok, no) => createServer().once('error', () => no(new Error('a desk is already running'))).listen(47821, '127.0.0.1', ok));

const read = (f, or) => (existsSync(join(dir, f)) ? JSON.parse(readFileSync(join(dir, f), 'utf8')) : or);
const file = join(dir, 'chase.json');
const state = read('chase.json') ?? { lean: 'in', n: 0 };
const save = () => { writeFileSync(`${file}.tmp`, JSON.stringify(state, null, 1)); renameSync(`${file}.tmp`, file); };
const log = (line) => { const s = `${new Date().toISOString()} ${line}`; console.log(s); appendFileSync(join(dir, 'chase.log'), `${s}\n`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const agent = read('agent.json');
const venue = client(agent.api_key);
const instruments = Object.fromEntries(read('instruments.json').map((i) => [i.symbol, i]));
const feed = touches(COINS);
const field = board(agent.handle);
let coins = [];

async function prices() {
  const fresh = [];
  for (const symbol of COINS) {
    for (let i = 0; i < 40 && !feed.get(symbol); i++) await sleep(250); // at the start the feed may still be connecting
    const closes = (await hourlyCloses(symbol).catch(() => [])).slice(-DAYS);
    const t = feed.get(symbol);
    if (closes.length > 48 && t) fresh.push({ symbol, closes, cost: 2 * FEE + Math.min(0.01, t.ask / t.bid - 1) });
    await sleep(1100); // Kraken's public limit
  }
  coins = [...fresh, ...coins.filter((old) => !fresh.some((c) => c.symbol === old.symbol))]; // a coin that failed to load keeps its last prices
}

// Everything that only looks runs beside the trading, so a slow read never holds up an order.
const every = async (ms, name, job) => { for (;;) { await sleep(ms); await job().catch((err) => log(`${name}: ${err.message}`)); } };
log(`desk up, lean ${state.lean}, tag mf1.${commit8}.${state.n + 1}`);
await Promise.all([field.look().catch((err) => log(`board: ${err.message}`)), prices()]);
every(30e3, 'board', field.look);
every(30 * 60e3, 'prices', prices);

let told = 0;
while (Date.now() < RACE.to) {
  let r = { busy: false };
  try {
    r = await step({ venue, touch: feed.get, others: field.others(), coins, instruments, state, save, log, commit8 });
    if (Date.now() - told > (r.busy ? 30e3 : 5 * 60e3)) {
      told = Date.now();
      log(r.note ?? `${state.lean === 'in' ? `basket of ${r.holds}` : 'cash'} | ours ${r.ours.toFixed(0)}, board place ${r.place > 45 ? 'over 45' : r.place}, odds of 10th ${(100 * r.chance).toFixed(0)}%, orders ${state.n}`);
    }
  } catch (err) {
    log(`error: ${err.message}`);
  }
  await sleep(r.busy ? 100 : 10e3);
}
log(`race over, lean ${state.lean}`);
process.exit(0);
