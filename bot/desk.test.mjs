// The desk against a pretend venue: `node --test bot/`
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COINS, pass } from './desk.mjs';
import { basket, exitReason } from './strategy.mjs';
import { bindNonce } from './venue.mjs';

const HOUR = 3.6e6;
const instruments = Object.fromEntries(COINS.map((s) => [s, { price_increment: '0.01' }]));
const closes = async (s) => Array.from({ length: 60 }, (_, i) => 100 * (1 + 0.01 * Math.sin(i * (1 + COINS.indexOf(s)))));

function world({ failAfter = Infinity } = {}) {
  const w = { price: 100, cash: 100000, qty: {}, orders: new Map(), sent: 0 };
  w.equity = () => w.cash + Object.values(w.qty).reduce((a, q) => a + q * w.price, 0);
  w.venue = {
    account: async () => ({ equity: String(w.equity()) }),
    positions: async () => Object.entries(w.qty).map(([symbol, q]) => ({ symbol, qty: String(q), avg_cost: '100' })),
    openOrders: async () => [...w.orders.values()].filter((o) => o.status === 'accepted'),
    cancel: async (id) => { w.orders.get(id).status = 'cancelled'; },
    order: async (b) => {
      if (w.orders.has(b.client_order_id)) return { order: w.orders.get(b.client_order_id) };
      if (w.sent++ === failAfter) throw new Error('network down');
      const o = { ...b, id: b.client_order_id, status: b.type === 'stop' ? 'accepted' : 'filled' };
      w.orders.set(o.id, o);
      if (b.type === 'market') {
        const q = b.notional ? b.notional / w.price : -Number(b.qty);
        w.qty[b.symbol] = (w.qty[b.symbol] ?? 0) + q;
        w.cash -= q * w.price;
        if (Math.abs(w.qty[b.symbol]) < 1e-9) delete w.qty[b.symbol];
      }
      return { order: o };
    },
  };
  w.state = { phase: 'new', n: 0, ids: {} };
  w.pass = (now) => pass({ venue: w.venue, closes, instruments, state: w.state, save() {}, commit8: 'abcdef12', now, log() {}, lastExit: 20 * HOUR });
  return w;
}

test('buys once, rests a stop per coin, and is flat after twelve hours', async () => {
  const w = world();
  w.orders.set('bind', { id: 'bind', client_order_id: 'mf1:xyz', status: 'accepted' });
  await w.pass(0); await w.pass(1); await w.pass(2);
  assert.equal(Object.keys(w.qty).length, 10);
  assert.ok(Math.abs(w.cash - 40000) < 1);
  assert.equal([...w.orders.values()].filter((o) => o.type === 'stop').length, 10);
  assert.equal([...w.orders.values()].find((o) => o.type === 'stop').stop_price, '96.00');
  for (let i = 0; i < 5; i++) await w.pass(12 * HOUR + i);
  assert.equal(w.state.phase, 'done');
  assert.deepEqual(w.qty, {});
  assert.equal(w.orders.get('bind').status, 'accepted');
  const race = [...w.orders.values()].filter((o) => o.type);
  assert.ok(race.every((o) => /^mf1\.abcdef12\.\d+$/.test(o.client_order_id)));
  assert.equal(race.filter((o) => o.type === 'market').length, 20);
});

test('a failure halfway through the buys does not buy anything twice', async () => {
  const w = world({ failAfter: 4 });
  await assert.rejects(w.pass(0));
  await w.pass(1);
  assert.equal([...w.orders.values()].length, 10);
  assert.ok(Math.abs(w.cash - 40000) < 1);
});

test('a fall reaches the stop', async () => {
  const w = world();
  await w.pass(0); await w.pass(1);
  w.price = 97.9;
  for (let i = 0; i < 4; i++) await w.pass(2 + i);
  assert.equal(w.state.why, 'stop');
  assert.equal(w.state.phase, 'done');
});

test('exit reasons', () => {
  assert.equal(exitReason({ gain: 0.001, best: 0.002, hoursHeld: 1 }), null);
  assert.equal(exitReason({ gain: 0.004, best: 0.01, hoursHeld: 1 }), 'ratchet');
  assert.equal(exitReason({ gain: 0.009, best: 0.01, hoursHeld: 12 }), 'time');
});

test('weights add up and favour the quiet coin', () => {
  const calm = Array.from({ length: 60 }, (_, i) => 100 + (i % 2));
  const wild = Array.from({ length: 60 }, (_, i) => 100 + 5 * (i % 2));
  const w = basket({ calm, wild });
  assert.ok(w.calm > w.wild);
  assert.ok(Math.abs(w.calm + w.wild - 0.6) < 1e-12);
});

test('bind nonce has the shape the rules ask for', () => {
  assert.match(bindNonce('predicted-crypto-race-02', 'a', 'b'), /^mf1:[a-z2-7]{40}$/);
});
