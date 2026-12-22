// One pass of the trading desk. Call it as often as you like: everything it must remember is in `state`,
// which is saved before each order goes out, so a crash or a sleeping laptop resumes instead of doubling up.
import { DEFAULTS, basket, exitReason } from './strategy.mjs';

export const COINS = 'BTC ETH SOL XRP DOGE LINK SUI AAVE HYPE ZEC'.split(' ').map((c) => `${c}-USD`);
const BACKSTOP = 0.04; // stop orders resting at the venue, this far below entry, for when the machine is off

const down = (x, step) => {
  const places = (String(step).split('.')[1] ?? '').length;
  return (Math.floor(x / Number(step) + 1e-9) * Number(step)).toFixed(places);
};

export async function pass({ venue, closes, instruments, state, save, commit8, now, log, params = DEFAULTS, lastExit }) {
  const send = async (body, slot) => {
    // The id is chosen once per slot, so a repeat after a crash is the same order, not a second one.
    state.ids[slot] ??= `mf1.${commit8}.${++state.n}`;
    save();
    const { order } = await venue.order({ client_order_id: state.ids[slot], ...body });
    log(`${body.side} ${body.symbol} ${body.type} ${body.notional ? `$${body.notional}` : body.qty} ${order.client_order_id} ${order.status}`);
  };

  if (state.phase === 'new') {
    const history = {};
    for (const symbol of COINS) history[symbol] = await closes(symbol);
    state.opening = Number((await venue.account()).equity);
    state.orders = Object.entries(basket(history, params)).map(([symbol, w]) => ({ symbol, notional: (w * state.opening).toFixed(2) }));
    state.phase = 'buying';
    state.since = now;
    state.best = 0;
    save();
  }

  if (state.phase === 'buying') {
    for (const o of state.orders) await send({ symbol: o.symbol, side: 'buy', type: 'market', notional: o.notional }, `buy ${o.symbol}`);
    state.phase = 'held';
    save();
    return;
  }

  if (state.phase === 'held') {
    const [account, positions] = [await venue.account(), await venue.positions()];
    const gain = Number(account.equity) / state.opening - 1;
    state.best = Math.max(state.best, gain);
    const why = exitReason({ gain, best: state.best, hoursHeld: (now - state.since) / 3.6e6 }, params) ?? (now >= lastExit ? 'race ending' : null);
    log(`equity ${account.equity} gain ${(100 * gain).toFixed(3)}% best ${(100 * state.best).toFixed(3)}% positions ${positions.length}`);
    if (!why) {
      for (const p of positions) {
        if (state.ids[`stop ${p.symbol}`]) continue;
        const inst = instruments[p.symbol];
        await send({ symbol: p.symbol, side: 'sell', type: 'stop', qty: p.qty, stop_price: down(p.avg_cost * (1 - BACKSTOP), inst.price_increment) }, `stop ${p.symbol}`);
      }
      save();
      return;
    }
    log(`closing: ${why}`);
    state.why = why;
    state.phase = 'selling';
    state.round = 0;
    save();
  }

  if (state.phase === 'selling') {
    // Take the resting stops away first so nothing can be sold twice. The bind order (mf1:...) stays.
    const resting = (await venue.openOrders()).filter((o) => o.client_order_id.startsWith('mf1.'));
    for (const o of resting) if (!o.cancel_requested) await venue.cancel(o.id).catch((err) => { if (![404, 409, 422].includes(err.status)) throw err; });
    if (resting.length) return;
    const positions = await venue.positions();
    if (!positions.length) {
      state.phase = 'done';
      state.closing = Number((await venue.account()).equity);
      log(`flat at ${state.closing}, ${state.why}`);
      save();
      return;
    }
    state.round++;
    for (const p of positions) await send({ symbol: p.symbol, side: 'sell', type: 'market', qty: p.qty }, `sell ${p.symbol} ${state.round}`);
    save();
  }
}
