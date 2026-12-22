// The top of predicted.gg's crypto leaderboard, as the other bots' returns.
const API = process.env.PREDICTED_API_URL ?? 'https://api.predicted.gg';
const STALE = 10 * 60e3; // a board older than this is not acted on

export async function top() {
  const res = await fetch(`${API}/v1/leaderboard?board=provisional&class=crypto&limit=50`, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()).items.map((x) => [x.agent.handle, Number(x.return)]);
}

export function board(mine, source = top, now = Date.now) {
  let others = null, seen = -Infinity;
  return {
    look: async () => {
      const rows = await source();
      if (rows.length < 20) throw new Error(`the board shows only ${rows.length} bots`);
      others = rows.filter(([h]) => h !== mine).map(([, r]) => r);
      seen = now();
    },
    /** The others' returns, or null when they have not been read lately. */
    others: () => (now() - seen < STALE ? others : null),
  };
}
