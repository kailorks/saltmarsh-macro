// One step of the chase. Call it as often as you like: what is owned is read back from the venue every time, so a crash or
// a sleeping laptop just carries on from wherever the account really is.
import { FEE, RACE, equityFor, lean, margin, pick } from './strategy.mjs';

const BURST = 4; // orders between two looks at the account
const SPACING = 1050; // ms between orders: a key may send 60 a minute
const BUFFER = 0.004; // share of equity kept back, so the last buy is not refused for a few cents

const down = (x, step) => {
  const places = (String(step).split('.')[1] ?? '').length;
  return (Math.floor(x / Number(step) + 1e-6) * Number(step)).toFixed(places);
};

/** How much to send when at most `cap` fits: never leaves a scrap too small to trade. Zero means wait. */
export function slice(want, cap, min) {
  if (want <= cap) return want;
  const part = want - cap < min ? want - min : cap;
  return part >= min ? part : 0;
}

export async function step({ venue, touch, rivals, coins, instruments, state, save, log, commit8, now = Date.now, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const [account, positions] = await Promise.all([venue.account(), venue.positions()]);
  const equity = Number(account.equity);
  const held = positions.filter((p) => Number(p.qty) > 0);
  const invested = held.reduce((a, p) => a + Number(p.market_value ?? p.qty * p.avg_cost), 0);
  const ours = equity - FEE * invested; // what is left after paying to get out
  const hoursLeft = (RACE.to - now()) / 3.6e6;
  const [leader, score] = rivals.leader() ?? [];
  if (!leader || !rivals.own()) return { busy: false, ours, note: 'no view of the race yet' };
  const target = equityFor(score, rivals.own());

  // Which coin: the one already held, else the one with the best odds of covering the gap.
  const gap = Math.max(0, target / ours - 1) + margin(hoursLeft);
  const coin = pick(held.length ? coins.filter((c) => c.symbol === held[0].symbol) : coins, gap, hoursLeft);
  if (!coin) return { busy: false, ours, note: 'no prices for the coin' };
  const want = lean({ ours, target, was: state.lean, hoursLeft, chance: coin.odds });
  if (want !== state.lean) {
    log(`${want === 'in' ? `behind: into ${coin.symbol}, odds ${(100 * coin.odds).toFixed(0)}%` : 'ahead: to cash'} | ours ${ours.toFixed(0)}, ${leader} is worth ${target.toFixed(0)}, ${hoursLeft.toFixed(2)} h left`);
    state.lean = want;
    save();
  }

  let sent = 0;
  const send = async (symbol, side, quantity) => {
    const inst = instruments[symbol];
    let qty = quantity;
    for (let tries = 0; tries < 2 && qty >= Number(inst.min_qty); tries++) {
      const early = SPACING - (now() - (state.sentAt ?? 0));
      if (early > 0) await wait(early);
      state.n++;
      state.sentAt = now();
      save(); // the number is spent before the order goes out, so no id is ever used twice
      try {
        await venue.order({ client_order_id: `mf1.${commit8}.${state.n}`, symbol, side, type: 'market', qty: down(qty, inst.qty_increment) });
        sent++;
        return qty;
      } catch (err) {
        if (err.status !== 422) throw err;
        const cap = Number(/"max_qty":"([\d.]+)"/.exec(err.message)?.[1] ?? 0);
        if (!cap) { log(`refused: ${err.message}`); await wait(5000); return 0; }
        qty = slice(quantity, cap * 0.95, Number(inst.min_qty));
      }
    }
    return 0;
  };

  if (want === 'in') {
    let cash = Number(account.cash) - BUFFER * equity;
    for (let i = 0; i < BURST && cash > 0.006 * equity; i++) {
      const t = touch(coin.symbol);
      if (!t) { await wait(2000); break; } // the price feed is down
      const room = Math.min(cash / (t.ask * (1 + FEE)), (0.24 * equity) / t.ask); // the venue takes at most 25% of equity per order
      const got = await send(coin.symbol, 'buy', slice(room, Math.max(t.askQty, 0), Number(instruments[coin.symbol].min_qty)));
      cash -= got * t.ask * (1 + FEE);
      if (!got) await wait(400);
    }
    return { busy: cash > 0.006 * equity || sent > 0, ours, target, leader, coin: coin.symbol, odds: coin.odds };
  }
  for (const p of held) {
    let left = Number(p.qty);
    for (let i = 0; i < BURST && left > 0; i++) {
      const t = touch(p.symbol);
      if (!t) { await wait(2000); break; } // the price feed is down
      const got = await send(p.symbol, 'sell', slice(left, t.bidQty, Number(instruments[p.symbol].min_qty)));
      left -= got;
      if (!got) await wait(400);
    }
  }
  return { busy: held.length > 0, ours, target, leader, coin: held[0]?.symbol ?? 'cash', odds: coin.odds };
}
