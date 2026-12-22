// Live loop. Usage: node bot/run.mjs <private dir> <first 8 hex of the submitted commit>
// The private directory holds agent.json (with api_key), instruments.json, and the desk's own state. It is never in the repo.
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pass } from './desk.mjs';
import { client, hourlyCloses } from './venue.mjs';

const [dir, commit8] = process.argv.slice(2);
if (!/^[0-9a-f]{8}$/.test(commit8 ?? '')) throw new Error('need the first 8 hex characters of the submitted commit');
const read = (f) => JSON.parse(readFileSync(join(dir, f), 'utf8'));
const LAST_EXIT = Date.parse('2026-12-22T20:45:00Z'); // half an hour before the race window shuts

const file = join(dir, `desk-${commit8}.json`);
const state = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { phase: 'new', n: 0, ids: {} };
const save = () => { writeFileSync(`${file}.tmp`, JSON.stringify(state, null, 1)); renameSync(`${file}.tmp`, file); };
const log = (line) => { const s = `${new Date().toISOString()} ${line}`; console.log(s); appendFileSync(join(dir, 'desk.log'), `${s}\n`); };
const venue = client(read('agent.json').api_key);
const instruments = Object.fromEntries(read('instruments.json').map((i) => [i.symbol, i]));

while (state.phase !== 'done') {
  try {
    await pass({ venue, closes: hourlyCloses, instruments, state, save, commit8, now: Date.now(), log, lastExit: LAST_EXIT });
  } catch (err) {
    log(`error: ${err.message}`);
  }
  await new Promise((r) => setTimeout(r, state.phase === 'held' ? 30_000 : 5_000));
}
