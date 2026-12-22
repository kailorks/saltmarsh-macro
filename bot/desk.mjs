// One pass of the trading desk. Call it as often as you like. What is owned is always read back from the venue, and the
// order in flight is saved before it goes out, so a crash or a sleeping laptop resumes instead of doubling up.
import { DEFAULTS, basket, exitReason } from './strategy.mjs';

export const COINS = 'BTC ETH SOL XRP DOGE LINK SUI AAVE HYPE ZEC'.split(' ').map((c) => `${c}-USD`);
const BACKSTOP = 0.04; // stop orders resting at the venue, this far below entry, for when the machine is off
const BUYING = 30 * 60e3; // how long to keep filling the basket before living with what was bought
const DUST = 0.03; // a gap smaller than this share of a coin's target is left alone
const MAX_STOPS = 8; // stop orders per coin

const down = (x, step) => {
  const places = (String(step).split('.')[1] ?? '').length;
  return (Math.floor(x / Number(step) + 1e-6) * Number(step)).toFixed(places);
};

/** How much to send when the venue caps an order at `cap`: never leaves a scrap too small to trade. Zero means wait. */
export function slice(want, cap, min) {
  if (want <= cap) return want;
  const part = want - cap < min ? want - min : cap;
  return part >= min ? part : 0;
}

export async function pass({ venue, closes, instruments, state, save, commit8, now, log, params = DEFAULTS, lastExit }) {
  // Sends one order, cut down to the venue's volume cap when it says so. Returns the quantity sent.
  const send = async (symbol, body, want) => {
    const inst = instruments[symbol];
    let qty = want;
    for (let tries = 0; tries < 2; tries++) {
      const text = down(qty, inst.qty_increment);
      if (Number(text) < Number(inst.min_qty)) return 0;
      state.inFlight = { client_order_id: `mf1.${commit8}.${++state.n}`, symbol, qty: text, ...body };
      save();
      try {
        const { order } = await venue.order(state.inFlight);
        log(`${body.side} ${symbol} ${body.type} ${text} ${order.client_order_id} ${order.status}`);
        state.inFlight = null;
        save();
        return Number(text);
      } catch (err) {
        if (err.status !== 422) throw err; // unknown fate: the next pass sends the very same order again
        state.inFlight = null;
        save();
        const cap = Number(/"max_qty":"([\d.]+)"/.exec(err.message)?.[1] ?? 0);
        if (!cap) log(`refused: ${err.message}`);
        qty = slice(want, cap * 0.9, Number(inst.min_qty));
        if (!qty) return 0;
      }
    }
    return 0;
  };

  if (state.inFlight) {
    await venue.order(state.inFlight).catch((err) => { if (err.status !== 422) throw err; });
    state.inFlight = null;
    save();
    return;
  }

  if (state.phase === 'new') {
    const history = {};
    for (const symbol of COINS) history[symbol] = await closes(symbol);
    state.opening = Number((await venue.account()).equity);
    state.targets = Object.fromEntries(Object.entries(basket(history, params)).map(([s, w]) => [s, w * state.opening]));
    Object.assign(state, { phase: 'open', since: now, best: 0 });
    save();
  }

  if (state.phase === 'done') return;
  const mine = (await venue.openOrders()).filter((o) => o.client_order_id.startsWith('mf1.')); // the bind order is mf1:...
  if (mine.some((o) => o.type === 'market')) return; // still filling: what is owned is not settled yet
  const positions = await venue.positions();

  if (state.phase === 'open') {
    const { equity } = await venue.account();
    const gain = Number(equity) / state.opening - 1;
    state.best = Math.max(state.best, gain);
    const why = exitReason({ gain, best: state.best, hoursHeld: (now - state.since) / 3.6e6 }, params) ?? (now >= lastExit ? 'race ending' : null);
    log(`equity ${equity} gain ${(100 * gain).toFixed(3)}% best ${(100 * state.best).toFixed(3)}% coins ${positions.length} stops ${mine.length}`);
    if (why) {
      log(`closing: ${why}`);
      Object.assign(state, { phase: 'selling', why });
      save();
    } else {
      let bought = 0;
      if (now - state.since < BUYING && !state.filled) {
        for (const [symbol, target] of Object.entries(state.targets)) {
          const p = positions.find((x) => x.symbol === symbol);
          const gap = target - (p ? p.qty * p.avg_cost : 0);
          if (gap < DUST * target) continue;
          bought++;
          const price = p?.mark_price ?? (await closes(symbol)).at(-1);
          await send(symbol, { side: 'buy', type: 'market' }, gap / price);
        }
      }
      if (bought) return;
      state.filled = true;
      for (const p of positions) {
        const stops = mine.filter((o) => o.symbol === p.symbol);
        const bare = p.qty - stops.reduce((a, o) => a + Number(o.qty), 0);
        if (bare < DUST * p.qty || stops.length >= MAX_STOPS) continue;
        await send(p.symbol, { side: 'sell', type: 'stop', stop_price: down(p.avg_cost * (1 - BACKSTOP), instruments[p.symbol].price_increment) }, bare);
      }
      save();
      return;
    }
  }

  // Selling. The resting stops go first, so nothing can be sold twice.
  for (const o of mine) if (!o.cancel_requested) await venue.cancel(o.id).catch((err) => { if (![404, 409].includes(err.status)) throw err; });
  if (mine.length) return;
  for (const p of positions) await send(p.symbol, { side: 'sell', type: 'market' }, Number(p.qty));
  if (!positions.length) {
    Object.assign(state, { phase: 'done', closing: Number((await venue.account()).equity) });
    log(`flat at ${state.closing}, ${state.why}`);
    save();
  }
}

/** Seconds until the next pass: quick while orders are being worked, slow while only watching. */
export const pause = (state) => (state.phase === 'open' && state.filled ? 20 : 5);
