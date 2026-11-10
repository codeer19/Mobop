/**
 * Artificial network latency, in the page. Installed with context.addInitScript before the app creates its socket.
 *
 * Why not CDP Network.emulateNetworkConditions: Chromium applies it to HTTP, not reliably to an open WebSocket, and the
 * server here is on localhost. This wrapper delays every websocket message by `ms` in BOTH directions (outgoing send(),
 * incoming onmessage), so the round trip is 2 x ms. A constant delay keeps the order of the messages (timers with the
 * same delay fire in the order they were set). The Socket.IO client times its clock-sync pings through the same socket,
 * so the app sees the delay exactly as it would see a slow Wi-Fi.
 */
export function lagScript(ms: number): string {
  return `
(() => {
  const D = ${JSON.stringify(ms)};
  const W = window.WebSocket;
  const onmsg = Object.getOwnPropertyDescriptor(W.prototype, 'onmessage');
  function P(url, protocols) {
    const ws = protocols === undefined ? new W(url) : new W(url, protocols);
    const send = ws.send.bind(ws);
    ws.send = (d) => { setTimeout(() => { try { send(d); } catch (e) {} }, D); };
    Object.defineProperty(ws, 'onmessage', {
      configurable: true,
      get() { return ws.__h || null; },
      set(h) {
        ws.__h = h;
        onmsg.set.call(ws, h ? (e) => setTimeout(() => h.call(ws, e), D) : null);
      },
    });
    return ws;
  }
  P.prototype = W.prototype;
  P.CONNECTING = W.CONNECTING; P.OPEN = W.OPEN; P.CLOSING = W.CLOSING; P.CLOSED = W.CLOSED;
  window.WebSocket = P;
  window.__lagMs = D;
})();
`;
}
