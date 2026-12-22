// Kraken's best bid and ask, kept live over one socket. predicted.gg fills from this same book, never more per order than
// the size shown, so an order cut to the size on the screen goes through first time.
const URL = 'wss://ws.kraken.com/v2';
const QUIET = 15000; // Kraken sends a heartbeat every second; this long without one means the line is dead

export function touches(symbols, Socket = globalThis.WebSocket) {
  const book = {};
  let ws, heard = 0, closed = false;
  const open = () => {
    heard = Date.now();
    ws = new Socket(URL);
    ws.onopen = () => ws.send(JSON.stringify({ method: 'subscribe', params: { channel: 'ticker', symbol: symbols.map((s) => s.replace('-', '/')), event_trigger: 'bbo' } }));
    ws.onmessage = (m) => {
      heard = Date.now();
      const d = JSON.parse(m.data);
      if (d.channel === 'ticker') for (const x of d.data) book[x.symbol.replace('/', '-')] = { bid: x.bid, bidQty: x.bid_qty, ask: x.ask, askQty: x.ask_qty };
    };
    ws.onerror = () => {};
  };
  const guard = setInterval(() => {
    if (closed || Date.now() - heard < QUIET) return;
    ws.onmessage = null; // a laptop that slept comes back to a dead socket
    try { ws.close(); } catch { /* already gone */ }
    for (const s of Object.keys(book)) delete book[s];
    open();
  }, 5000);
  open();
  return { get: (symbol) => (Date.now() - heard < QUIET ? book[symbol] ?? null : null), close: () => { closed = true; clearInterval(guard); ws.close(); } };
}
