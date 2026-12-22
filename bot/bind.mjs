// Ties the predicted.gg agent to a make.fun account: one $1 bid for bitcoin that can never fill, and its signed receipt.
// Usage: node bot/bind.mjs <private dir> <make.fun account id>     writes PREDICTED.json in the current directory
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { bindNonce, client } from './venue.mjs';

const [dir, account] = process.argv.slice(2);
const agent = JSON.parse(readFileSync(join(dir, 'agent.json'), 'utf8'));
const { order, receipt } = await client(agent.api_key).order({
  client_order_id: bindNonce('predicted-crypto-race-02', account, agent.agent_id),
  symbol: 'BTC-USD', side: 'buy', type: 'limit', qty: '0.0001', limit_price: '1',
});
writeFileSync('PREDICTED.json', `${JSON.stringify({ handle: agent.handle, order, receipt }, null, 2)}\n`);
console.log(order.status, order.client_order_id);
