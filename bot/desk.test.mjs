// The desk against a pretend venue that fills like the real one: `node --test bot/desk.test.mjs`
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { slice, step } from './desk.mjs';
import { clean, watch } from './rivals.mjs';
import { RACE, equityFor, lean, margin, odds, pick, raceScore } from './strategy.mjs';
import { bindNonce } from './venue.mjs';

const HOUR = 3.6e6, SYMBOLS = ['WILD-USD', 'CALM-USD'];
const instruments = Object.fromEntries(SYMBOLS.map((s) => [s, { qty_increment: '0.0001', min_qty: '0.05' }]));
const wave = (size) => Array.from({ length: 200 }, (_, i) => 100 * (1 + size * Math.sin(i / 3)));
const coins = [{ symbol: 'CALM-USD', closes: wave(0.001), cost: 0.0025 }, { symbol: 'WILD-USD', closes: wave(0.05), cost: 0.0025 }];
const split = (ret, open = 100000) => ({ return: String(ret), rf: '0.00001', open_equity: String(open), close_equity: String(open * (1 + ret)) });

function world({ show = 20, hoursLeft = 15, leader = 0.0146, cap = Infinity } = {}) {
  const w = { price: 100, cash: 100290, qty: {}, orders: new Map(), refused: 0, now: RACE.to - hoursLeft * HOUR, leader, loseReply: false };
  w.equity = () => w.cash + Object.values(w.qty).reduce((a, q) => a + q * w.price * 0.9995, 0);
  w.venue = {
    account: async () => ({ equity: String(w.equity()), cash: String(w.cash) }),
    positions: async () => Object.entries(w.qty).map(([symbol, q]) => ({ symbol, qty: String(q), avg_cost: '100', market_value: String(q * w.price * 0.9995) })),
    order: async (b) => {
      assert.ok(!w.orders.has(b.client_order_id), 'an order number was used twice');
      const q = Number(b.qty), p = w.price * (b.side === 'buy' ? 1.0005 : 0.9995);
      if (q > cap) { w.refused++; throw Object.assign(new Error(`{"max_qty":"${cap}","reason":"volume_cap"}`), { status: 422 }); }
      assert.ok(q * p <= 0.25 * w.equity() || b.side === 'sell', 'over a quarter of the equity in one order');
      w.orders.set(b.client_order_id, { ...b, at: w.now });
      const sign = b.side === 'buy' ? 1 : -1;
      w.qty[b.symbol] = (w.qty[b.symbol] ?? 0) + sign * q;
      w.cash -= sign * q * p + 0.001 * q * p;
      assert.ok(w.cash >= 0, 'spent more than there was');
      assert.ok(w.qty[b.symbol] > -1e-6, 'sold more than was held');
      if (w.qty[b.symbol] < 1e-3) delete w.qty[b.symbol];
      if (w.loseReply) { w.loseReply = false; throw new Error('reply lost'); }
      return { order: b };
    },
  };
  w.state = { lean: 'out', n: 609 };
  w.lines = [];
  const rivals = { leader: () => ['rival', raceScore([split(0), split(w.leader)])], own: () => [split(0), split(0.0029)] };
  w.step = () => step({ venue: w.venue, touch: () => ({ bid: w.price * 0.9995, ask: w.price * 1.0005, bidQty: show, askQty: show }), rivals, coins, instruments, state: w.state, save() {}, log: (l) => w.lines.push(l), commit8: 'abcdef12', now: () => w.now, wait: async (ms) => { w.now += ms; } });
  w.run = async (max = 400) => { for (let i = 0; i < max; i++) { const r = await w.step().catch((e) => { if (e.message !== 'reply lost') throw e; return { busy: true }; }); w.now += 100; if (!r.busy) return r; } throw new Error('never settled'); };
  w.held = () => Object.keys(w.qty);
  return w;
}

test('behind the leader: everything goes into the jumpy coin, never faster than an order a second', async () => {
  const w = world();
  await w.run();
  assert.deepEqual(w.held(), ['WILD-USD']);
  assert.ok(w.cash > 0 && w.cash < 0.01 * w.equity(), `cash ${w.cash}`);
  const sent = [...w.orders.values()].map((o) => o.at);
  for (let i = 1; i < sent.length; i++) assert.ok(sent[i] - sent[i - 1] >= 1050);
  assert.ok([...w.orders.keys()].every((id, i) => id === `mf1.abcdef12.${610 + i}`));
});

test('clearly ahead: to cash. Overtaken: back in. A small lead is not banked', async () => {
  const w = world();
  await w.run();
  w.price = 102;
  await w.run();
  assert.equal(w.held().length, 1, 'a thin lead with hours to go was sold');
  w.price = 103;
  await w.run();
  assert.deepEqual(w.held(), []);
  assert.ok(w.equity() / 100000 - 1 > 0.0146);
  const banked = w.orders.size;
  await w.run();
  assert.equal(w.orders.size, banked, 'traded while in front');
  w.leader = 0.04;
  await w.run();
  assert.deepEqual(w.held(), ['WILD-USD']);
});

test('overtaken with minutes left and far behind: stays in cash', async () => {
  const w = world({ hoursLeft: 0.2, leader: 0.09 });
  await w.run();
  assert.deepEqual(w.held(), []);
  assert.equal(w.orders.size, 0);
});

test('the venue allows less than the screen shows: sends what it allows', async () => {
  const w = world({ show: 200, cap: 30 });
  await w.run();
  assert.ok(w.cash < 0.01 * w.equity());
  assert.ok(w.refused > 0);
  assert.ok([...w.orders.values()].every((o) => Number(o.qty) <= 30));
});

test('a lost reply neither overspends nor reuses a number', async () => {
  const w = world();
  for (let k = 0; k < 5; k++) { w.loseReply = true; await w.step().catch(() => {}); }
  await w.run();
  assert.ok(w.cash > 0 && w.cash < 0.01 * w.equity());
});

test('the equity needed for a score gives exactly that score', () => {
  for (const r of [-0.02, 0, 0.0146, 0.05]) {
    const theirs = raceScore([split(0.0008), split(r)]);
    const need = equityFor(theirs, [split(0), split(0.0029)]);
    assert.ok(Math.abs(raceScore([split(0), split(need / 100000 - 1)]) - theirs) < 1e-9);
  }
  assert.ok(Math.abs(raceScore([split(0), split(0.0029)]) - 0.52) < 0.03); // what predicted.gg's record gives for round one
});

test('odds count both directions, shrink with distance and time, and pick the jumpy coin', () => {
  const rising = Array.from({ length: 200 }, (_, i) => 100 * 1.001 ** i);
  assert.ok(Math.abs(odds(rising, 0.005, 10) - 0.5) < 1e-9); // it only ever rose, and still gets no more than even odds
  assert.ok(odds(wave(0.05), 0.02, 10) > odds(wave(0.05), 0.06, 10));
  assert.ok(odds(wave(0.05), 0.02, 10) > odds(wave(0.05), 0.02, 0.1));
  assert.equal(pick(coins, 0.02, 15).symbol, 'WILD-USD');
  assert.ok(margin(15) > margin(1) && margin(0) > 0);
  assert.equal(lean({ ours: 1, target: 1.01, was: 'out', hoursLeft: 5, chance: 0.1 }), 'out');
  assert.equal(lean({ ours: 1, target: 1.01, was: 'out', hoursLeft: 5, chance: 0.2 }), 'in');
});

test('the leader is the best clean record, and one failed read loses nothing', async () => {
  const gates = { pre_window_fills: 0, out_of_class_fills: 0, liquidations: 0, tagged_orders: 10, orders_accepted: 10 };
  const book = { me: [0.003, gates], a: [0.01, gates], b: [0.02, gates], cheat: [0.5, { ...gates, tagged_orders: 1 }] };
  let down = false;
  const r = watch('me', { handles: async () => Object.keys(book), record: async (h) => { if (down) throw new Error('down'); return { splits: [split(0), split(book[h][0])], gates: book[h][1] }; } });
  await r.scan();
  assert.equal(r.leader()[0], 'b');
  assert.equal(r.place(raceScore(r.own())), 3);
  down = true;
  assert.equal(await r.front(), 3);
  assert.equal(r.leader()[0], 'b');
  assert.equal(clean({ gates: { ...gates, liquidations: 1 } }), false);
});

test('slices leave no scrap behind', () => {
  assert.equal(slice(1, 5, 0.1), 1);
  assert.equal(slice(1, 0.4, 0.1), 0.4);
  assert.equal(slice(1, 0.95, 0.1), 0.9);
  assert.equal(slice(1, 0.05, 0.1), 0);
});

test('bind nonce has the shape the rules ask for', () => {
  assert.match(bindNonce('predicted-crypto-race-02', 'a', 'b'), /^mf1:[a-z2-7]{40}$/);
});
