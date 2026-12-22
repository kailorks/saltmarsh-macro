// Thin client for predicted.gg (orders, account) and Kraken (prices: predicted.gg serves none).
import { createHash } from 'node:crypto';

const API = process.env.PREDICTED_API_URL ?? 'https://api.predicted.gg';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function client(key, { fetch: get = fetch, wait = sleep } = {}) {
  // Every write is safe to repeat: orders carry a client_order_id the venue treats as an idempotency key.
  async function call(method, path, body, headers = {}) {
    for (let attempt = 0; ; attempt++) {
      let res;
      try {
        res = await get(API + path, {
          method,
          headers: { authorization: `Bearer ${key}`, ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
          body: body && !Buffer.isBuffer(body) ? JSON.stringify(body) : body,
          signal: AbortSignal.timeout(15000),
        });
      } catch (err) {
        if (attempt >= 4) throw err;
        await wait(1000 * 2 ** attempt);
        continue;
      }
      const text = await res.text();
      if (res.ok) return text ? JSON.parse(text) : null;
      if ((res.status === 429 || res.status >= 500) && attempt < 4) {
        await wait(1000 * Math.max(Number(res.headers.get('retry-after')) || 0, 2 ** attempt));
        continue;
      }
      throw Object.assign(new Error(`${method} ${path}: HTTP ${res.status} ${text.slice(0, 300)}`), { status: res.status });
    }
  }
  return {
    call,
    account: () => call('GET', '/v1/account'),
    positions: async () => (await call('GET', '/v1/positions')).items,
    openOrders: async () => (await call('GET', '/v1/orders?status=open&limit=500')).items,
    order: (body) => call('POST', '/v1/orders', { asset_class: 'crypto', time_in_force: 'gtc', ...body }),
    cancel: (id) => call('DELETE', `/v1/orders/${id}`),
  };
}

const KRAKEN = { BTC: 'XBT', DOGE: 'XDG' };

/** Hourly closes from Kraken, oldest first, the unfinished hour last. */
export async function hourlyCloses(symbol, get = fetch) {
  const coin = symbol.split('-')[0];
  const res = await get(`https://api.kraken.com/0/public/OHLC?pair=${KRAKEN[coin] ?? coin}USD&interval=60`, { signal: AbortSignal.timeout(15000) });
  const doc = await res.json();
  if (doc.error?.length) throw new Error(`Kraken ${symbol}: ${doc.error.join(', ')}`);
  const rows = Object.entries(doc.result).find(([k]) => k !== 'last')[1];
  return rows.map((r) => Number(r[4]));
}

/** The nonce that ties a predicted.gg agent to one make.fun account and one competition. */
export function bindNonce(slug, accountId, agentId) {
  const digest = createHash('sha256').update(`makefun predicted bind v1\n${slug}\n${accountId}\n${agentId}`).digest();
  let bits = '';
  for (const b of digest) bits += b.toString(2).padStart(8, '0');
  let out = '';
  for (let i = 0; i < 200; i += 5) out += 'abcdefghijklmnopqrstuvwxyz234567'[parseInt(bits.slice(i, i + 5), 2)];
  return `mf1:${out}`;
}
