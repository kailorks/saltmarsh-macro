// Where the race stands. The bounty's own board is only refreshed now and then, so this reads every rival's public
// record from predicted.gg and scores it with the bounty's formula.
import { RACE, raceScore } from './strategy.mjs';

const API = process.env.PREDICTED_API_URL ?? 'https://api.predicted.gg';
const BOARD = 'https://make.fun/api/competitions/predicted-crypto-race-02/leaderboard';
const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function read(url) {
  for (let tries = 0; ; tries++) {
    const res = await fetch(url, { signal: AbortSignal.timeout(20000) }).catch(() => null);
    if (res?.ok) return res.json();
    if (tries >= 3 || (res && res.status !== 429 && res.status < 500)) throw new Error(`${url}: ${res?.status ?? 'no answer'}`);
    await sleep(1000 * Math.max(Number(res?.headers.get('retry-after')) || 0, 2 ** tries));
  }
}

export const web = {
  handles: async () => (await read(BOARD)).entries.map((e) => (e.entry_link_url ?? '').split('/a/')[1]).filter(Boolean),
  record: (handle) => read(`${API}/v1/agents/${handle}/window?from=${iso(RACE.from)}&to=${iso(RACE.to)}&class=crypto`),
};

/** Nothing on the record that keeps it from a prize. Too few fills does not count: those can still come. */
export const clean = ({ gates: g }) => !g.pre_window_fills && !g.out_of_class_fills && !g.liquidations && g.tagged_orders >= 0.75 * g.orders_accepted;

export function watch(mine, source = web) {
  const scores = new Map();
  let own = null;

  async function refresh(handles, workers) {
    const queue = [...handles];
    let missed = 0;
    await Promise.all(Array.from({ length: workers }, async () => {
      for (let h; (h = queue.shift()); ) {
        try {
          const w = await source.record(h);
          if (!w.splits?.length) continue;
          if (h === mine) own = w.splits;
          else if (clean(w)) scores.set(h, raceScore(w.splits));
          else scores.delete(h);
        } catch { missed++; }
      }
    }));
    return missed;
  }

  const ranked = () => [...scores].sort((a, b) => b[1] - a[1]);
  return {
    /** Reads everyone. About a minute for 700 rivals at four at a time. */
    scan: async () => { const all = await source.handles(); return { rivals: all.length, missed: await refresh([...new Set([mine, ...all])], 4) }; },
    /** Reads only ourselves and the front of the field. */
    front: (n = 15) => refresh([mine, ...ranked().slice(0, n).map(([h]) => h)], 3),
    leader: () => ranked()[0] ?? null,
    place: (score) => 1 + ranked().filter(([, s]) => s > score).length,
    own: () => own,
  };
}
