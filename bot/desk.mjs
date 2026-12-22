// One step of the desk. Call it as often as you like: what is owned is read back from the venue every time, so a crash or
// a sleeping laptop just carries on from wherever the account really is.
import { DEFAULTS, FEE, RACE, blend, lean, odds, placeOf, returnFor } from './strategy.mjs';

const BURST = 4; // orders between two looks at the account
const SPACING = 1050; // ms between orders: a key may send 60 a minute
const START = 100000; // every agent starts with this, and the board's returns count from it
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

export async function step({ venue, touch, others, coins, instruments, state, save, log, commit8, now = Date.now, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const [account, positions] = await Promise.all([venue.account(), venue.positions()]);
  const equity = Number(account.equity);
  const held = positions.filter((p) => Number(p.qty) > 0);
  const invested = held.reduce((a, p) => a + Number(p.market_value ?? p.qty * p.avg_cost), 0);
  const ours = equity - FEE * invested; // what is left after paying to get out
  const hoursLeft = (RACE.to - now()) / 3.6e6;
  if (!others) return { busy: false, ours, note: 'no view of the predicted.gg board' }; // blind: change nothing
  if (!coins.length) return { busy: false, ours, note: 'no prices yet' };
  const place = placeOf(ours / START - 1, others);

  // The odds that the basket gets us to the place we stop at, its own round-trip cost included.
  const gap = Math.max(0, (START * (1 + (returnFor(DEFAULTS.stopAt, others) ?? 0))) / ours - 1);
  const cost = coins.reduce((a, c) => a + c.cost, 0) / coins.length;
  const chance = odds(blend(coins.map((c) => c.closes)), gap + cost, hoursLeft);
  const want = lean({ place, was: state.lean, chance });
  if (want !== state.lean) {
    log(`${want === 'in' ? 'behind: into the basket' : 'ahead: to cash'} | place ${place} on the board, ours ${ours.toFixed(0)}, odds of ${DEFAULTS.stopAt}th ${(100 * chance).toFixed(0)}%, ${hoursLeft.toFixed(2)} h left`);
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

  const seen = { ours, place, chance, holds: held.length };
  if (want === 'in') {
    // Always the smallest holding next, up to an even share. Once the cash is spent nothing is rebalanced.
    let cash = Number(account.cash) - BUFFER * equity;
    const share = ((1 - BUFFER) * equity) / coins.length;
    const value = new Map(coins.map((c) => [c.symbol, 0]));
    for (const p of held) if (value.has(p.symbol)) value.set(p.symbol, Number(p.market_value ?? p.qty * p.avg_cost));
    for (let i = 0; i < BURST && cash > 0.006 * equity && value.size; i++) {
      const [symbol, worth] = [...value].sort((a, b) => a[1] - b[1])[0];
      const t = touch(symbol);
      const room = t ? Math.min(cash / (t.ask * (1 + FEE)), (share - worth) / t.ask) : 0;
      const got = room > 0 ? await send(symbol, 'buy', slice(room, t.askQty, Number(instruments[symbol].min_qty))) : 0;
      cash -= got * (t?.ask ?? 0) * (1 + FEE);
      if (got) value.set(symbol, worth + got * t.ask);
      else { value.delete(symbol); await wait(400); } // nothing to be had right now: on to the next coin
    }
    return { busy: cash > 0.006 * equity || sent > 0, ...seen };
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
  return { busy: held.length > 0, ...seen };
}
