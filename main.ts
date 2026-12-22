// What the grader runs: hand over the bind receipt, byte for byte. The trading itself is in bot/ and runs elsewhere.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const from = `${process.env.MAKEFUN_BOT_DIR ?? '/bot'}/PREDICTED.json`;
const to = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const receipt = readFileSync(from);
const { handle, order } = JSON.parse(receipt.toString('utf8'));
if (!handle || !/^mf1:[a-z2-7]{40}$/.test(order?.client_order_id)) throw new Error('PREDICTED.json is not a bind receipt');

mkdirSync(to, { recursive: true });
writeFileSync(`${to}/PREDICTED.json`, receipt);
