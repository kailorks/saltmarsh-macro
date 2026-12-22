// The desk against a pretend venue with the real one's volume cap: `node --test bot/desk.test.mjs`
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COINS, pass, slice } from './desk.mjs';
import { basket, exitReason } from './strategy.mjs';
import { bindNonce } from './venue.mjs';

const HOUR = 3.6e6;
const instruments = Object.fromEntries(COINS.map((s) => [s, { price_increment: '0.01', qty_increment: '0.0001', min_qty: '0.05' }]));
const closes = async (s) => [...Array.from({ length: 60 }, (_, i) => 100 * (1 + 0.01 * Math.sin(i * (1 + COINS.indexOf(s))))), 100];

function world({ cap = Infinity, loseReply = -1 } = {}) {
  const w = { price: 100, cash: 100000, qty: {}, orders: new Map(), sent: 0, now: 0 };
  w.equity = () => w.cash + Object.values(w.qty).reduce((a, q) => a + q * w.price, 0);
  w.venue = {
    account: async () => ({ equity: String(w.equity()) }),
    positions: async () => Object.entries(w.qty).map(([symbol, q]) => ({ symbol, qty: String(q), avg_cost: '100', mark_price: String(w.price) })),
    openOrders: async () => [...w.orders.values()].filter((o) => o.status === 'accepted'),
    cancel: async (id) => { w.orders.get(id).status = 'cancelled'; },
    order: async (b) => {
      if (w.orders.has(b.client_order_id)) return { order: w.orders.get(b.client_order_id) };
      if (Number(b.qty) > cap) throw Object.assign(new Error(`{"max_qty":"${cap}","reason":"volume_cap"}`), { status: 422 });
      const o = { ...b, id: b.client_order_id, status: b.type === 'stop' ? 'accepted' : 'filled' };
      w.orders.set(o.id, o);
      if (b.type === 'market') {
        const q = (b.side === 'buy' ? 1 : -1) * Number(b.qty);
        w.qty[b.symbol] = (w.qty[b.symbol] ?? 0) + q;
        w.cash -= q * w.price;
        if (Math.abs(w.qty[b.symbol]) < 1e-9) delete w.qty[b.symbol];
      }
      if (w.sent++ === loseReply) throw new Error('reply lost');
      return { order: o };
    },
  };
  w.state = { phase: 'new', n: 0 };
  w.pass = () => pass({ venue: w.venue, closes, instruments, state: w.state, save() {}, commit8: 'abcdef12', now: w.now += 5000, log() {}, lastExit: 20 * HOUR });
  w.run = async (n) => { for (let i = 0; i < n && w.state.phase !== 'done'; i++) await w.pass().catch((e) => { if (e.message !== 'reply lost') throw e; }); };
  w.all = (type) => [...w.orders.values()].filter((o) => o.type === type);
  return w;
}

for (const cap of [Infinity, 15]) {
  test(`fills the basket, rests stops, and is flat after twelve hours (cap ${cap})`, async () => {
    const w = world({ cap });
    w.orders.set('bind', { id: 'bind', client_order_id: 'mf1:xyz', status: 'accepted' });
    await w.run(40);
    assert.equal(Object.keys(w.qty).length, 10);
    assert.ok(w.cash > 39990 && w.cash < 42000, `cash ${w.cash}`);
    for (const s of COINS) {
      const covered = w.all('stop').filter((o) => o.symbol === s).reduce((a, o) => a + Number(o.qty), 0);
      assert.ok(covered <= w.qty[s] + 1e-9 && covered > 0.5 * w.qty[s]);
    }
    w.now = 12 * HOUR;
    await w.run(60);
    assert.equal(w.state.phase, 'done');
    assert.equal(w.state.why, 'time');
    assert.deepEqual(w.qty, {});
    assert.equal(w.orders.get('bind').status, 'accepted');
    assert.ok([...w.orders.keys()].every((id) => id === 'bind' || /^mf1\.abcdef12\.\d+$/.test(id)));
  });
}

test('an order whose reply was lost is not sent twice', async () => {
  for (let k = 0; k < 10; k++) {
    const w = world({ loseReply: k });
    await w.run(10);
    assert.ok(w.cash > 39990, `cash ${w.cash}`);
    assert.equal(w.all('market').length, 10);
  }
});

test('a fall while still buying reaches the stop', async () => {
  const w = world({ cap: 9 });
  await w.run(3);
  w.price = 90;
  await w.run(60);
  assert.equal(w.state.why, 'stop');
  assert.deepEqual(w.qty, {});
});

test('slices leave no scrap behind', () => {
  assert.equal(slice(1, 5, 0.1), 1);
  assert.equal(slice(1, 0.4, 0.1), 0.4);
  assert.equal(slice(1, 0.95, 0.1), 0.9);
  assert.equal(slice(1, 0.05, 0.1), 0);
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
