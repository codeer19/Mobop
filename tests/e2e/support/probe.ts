/**
 * In-page timing probe for the latency measurements (acceptance j). Installed with context.addInitScript
 * (PhoneOpts.probe), so it patches WebSocket before the app creates its socket. Everything is stamped with the page's own
 * clock in epoch ms (performance.timeOrigin + performance.now()), the same clock as support/slime-trace.ts.
 *
 *   window.__wsProbe.sent : input:* messages the page sent         { t, ev, p }
 *   window.__wsProbe.recv : game:events / game:snap it received   { t, ev, tick, events? }
 */
export const WS_PROBE_SCRIPT = `
(() => {
  const W = window.WebSocket;
  const probe = (window.__wsProbe = { sent: [], recv: [] });
  const now = () => performance.timeOrigin + performance.now();
  const parse = (d) => {
    if (typeof d !== 'string' || !d.startsWith('42')) return null;
    const i = d.indexOf('[');
    if (i < 0 || i > 6) return null;
    try { const a = JSON.parse(d.slice(i)); return { ev: a[0], p: a[1] }; } catch { return null; }
  };
  function P(url, protocols) {
    const ws = protocols === undefined ? new W(url) : new W(url, protocols);
    const send = ws.send.bind(ws);
    ws.send = (d) => {
      const m = parse(d);
      if (m && typeof m.ev === 'string' && m.ev.startsWith('input:')) probe.sent.push({ t: now(), ev: m.ev, p: m.p });
      return send(d);
    };
    ws.addEventListener('message', (e) => {
      const t = now();
      const m = parse(e.data);
      if (!m) return;
      if (m.ev === 'game:events') probe.recv.push({ t, ev: m.ev, tick: m.p.tick, events: m.p.events });
      else if (m.ev === 'game:snap' && probe.recv.length < 20000) probe.recv.push({ t, ev: m.ev, tick: m.p.tick });
    });
    return ws;
  }
  P.prototype = W.prototype;
  P.CONNECTING = W.CONNECTING; P.OPEN = W.OPEN; P.CLOSING = W.CLOSING; P.CLOSED = W.CLOSED;
  window.WebSocket = P;
})();
`;

export interface ProbeSent {
  t: number;
  ev: string;
  p: { vx?: number; vy?: number; touchX: number; touchY: number; renderTick: number };
}
export interface ProbeRecv {
  t: number;
  ev: string;
  tick: number;
  events?: { type: string; playerId?: string; [k: string]: unknown }[];
}
