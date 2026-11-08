/**
 * Decision logic of the scripted player (support/bot.ts), kept free of imports and closures over module state so that
 * it can run in two places: inside the page (serialised with Function.prototype.toString) and in the offline lab
 * (support/sim-lab.ts) against the real @mobop/sim.
 *
 * It only uses what a person has: the ball and the own slime as rendered (about `lead` s old) and the swipe rules.
 * Method: forward-simulate the own slime and the ball for the 0.35 s swing of a candidate swipe (the same impulse /
 * jump / friction rules as packages/sim) and fire the swipe whose swing touches the ball and sends it where we want.
 * Team frame: ux = +1 means "toward the net".
 */
export interface BrainK {
  g: number;
  pg: number;
  drag: number;
  pdrag: number;
  friction: number;
  rs: number;
  rb: number;
  iMin: number;
  iMax: number;
  sMin: number;
  sMax: number;
  jumpAngle: number;
  jumpMin: number;
  jumpMax: number;
  steer: number;
  dive: number;
  boost: number;
  maxVx: number;
  maxSpeed: number;
  hitMin: number;
  hitMax: number;
  carry: number;
  maxUp: number;
  maxBall: number;
  apex: number;
  swingTicks: number;
  floorY: number;
  netX: number;
  netHalf: number;
  netTopY: number;
  width: number;
}

export interface BrainBody {
  x: number;
  y: number;
  vx: number;
  vy: number;
}
export interface BrainMe extends BrainBody {
  onGround: boolean;
  boosts: number;
}
export interface BrainIn {
  me: BrainMe;
  ball: BrainBody;
  /** +1: the net is to the right of this team, -1: to the left. */
  dir: 1 | -1;
  /** Slime x range of the team side (physics). */
  lo: number;
  hi: number;
  /** Where the slime wants to stand (own phone) */
  homeLo: number;
  homeHi: number;
  /** +1: send the ball over the net; -1: pass it back toward `mateX`. */
  aim: 1 | -1;
  mateX: number;
  /** Seconds the observation is old; the brain advances both bodies by this much first. */
  lead: number;
  /** Swipe speed (mm/s) for hit swipes; the brain also tries a few other speeds. */
  swipeSpeed: number;
  /** Latest time (s) from now at which a contact is still accepted for firing. */
  fireWithin: number;
  /** Contact radius used for planning (< rs + rb gives a safety margin). */
  reach: number;
}
export type Decision =
  | { kind: 'hit'; vx: number; vy: number; tc: number; score: number }
  | { kind: 'move'; vx: number; vy: number }
  | { kind: 'wait' };

/** What a bot knows each time it looks (team frame is derived inside). */
export interface BotObs {
  /** Rally phase, not paused. */
  live: boolean;
  me: BrainMe;
  ball: BrainBody;
  /** Own phone's rect and the teammate's rect on the far side from the net (or null). */
  rect: { x: number; w: number; team: 0 | 1 };
  mate: { x: number; w: number } | null;
}
export interface BotMemo {
  plan: { skip: boolean; aim: 1 | -1 } | null;
  lastSwipe: number;
  skipped: number;
}
export interface BotRunOpts {
  miss: number;
  awayProb: number;
  swipeSpeed: number;
  lead: number;
  cooldownMs: number;
}
export interface BotAction {
  vx: number;
  vy: number;
  hit: boolean;
}

/**
 * One look of the scripted player: decides whether to swipe now (a hit or a positioning swipe).
 * Needs brainDecide in scope when serialised (support/bot.ts defines both).
 */
export function botStep(K: BrainK, o: BotRunOpts, obs: BotObs, memo: BotMemo, nowMs: number, rnd: () => number): BotAction | null {
  if (!obs.live) {
    memo.plan = null;
    return null;
  }
  // the observation is `lead` old and does not yet show our own last swipe: wait until it does
  if (nowMs - memo.lastSwipe < Math.max(o.cooldownMs, o.lead * 1000 + 130)) return null;
  const dir: 1 | -1 = obs.rect.team === 0 ? 1 : -1;
  const b = obs.ball;
  // the serve hold: the ball hangs motionless until a slime touches it or 1.5 s pass
  if (b.vx === 0 && b.vy === 0) return null;
  const hitY = obs.me.y - (K.rs + K.rb) * 0.8;
  const dy = hitY - b.y;
  let t = 0;
  if (dy > 0) t = Math.min(2, (-b.vy + Math.sqrt(b.vy * b.vy + 2 * K.g * dy)) / K.g);
  const bx = b.x + b.vx * t;
  const mine = bx > obs.rect.x - 14 && bx < obs.rect.x + obs.rect.w + 14 && dir * (bx - K.netX) < 0;
  if (!mine) {
    memo.plan = null;
    return null;
  }
  if (!memo.plan) {
    const away = obs.mate !== null && rnd() < o.awayProb;
    memo.plan = { skip: rnd() < o.miss, aim: away ? -1 : 1 };
    if (memo.plan.skip) memo.skipped++;
  }
  if (memo.plan.skip) return null;
  const lo = obs.rect.team === 0 ? K.rs : K.netX + K.netHalf + K.rs;
  const hi = obs.rect.team === 0 ? K.netX - K.netHalf - K.rs : K.width - K.rs;
  const d = brainDecide(K, {
    me: obs.me,
    ball: b,
    dir,
    lo,
    hi,
    homeLo: obs.rect.x + K.rs,
    homeHi: obs.rect.x + obs.rect.w - K.rs,
    aim: memo.plan.aim,
    mateX: obs.mate ? obs.mate.x + obs.mate.w / 2 : 0,
    lead: o.lead,
    swipeSpeed: o.swipeSpeed,
    fireWithin: 0.3,
    reach: K.rs + K.rb - 3,
  });
  if (d.kind === 'wait') return null;
  memo.lastSwipe = nowMs;
  if (d.kind === 'hit') {
    memo.plan = null;
    return { vx: d.vx, vy: d.vy, hit: true };
  }
  return { vx: d.vx, vy: d.vy, hit: false };
}

export function brainDecide(K: BrainK, inp: BrainIn): Decision {
  const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
  const H = 1 / 60;
  const adv = (b: BrainBody, steps: number): BrainBody => {
    let { x, y, vx, vy } = b;
    for (let i = 0; i < steps; i++) {
      vy += K.g * H;
      vx *= 1 - K.drag * H;
      vy *= 1 - K.drag * H;
      x += vx * H;
      y += vy * H;
      if (x - K.rb < 0) {
        x = K.rb;
        vx = Math.abs(vx) * 0.72;
      } else if (x + K.rb > K.width) {
        x = K.width - K.rb;
        vx = -Math.abs(vx) * 0.72;
      }
    }
    return { x, y, vx, vy };
  };
  const slimeStep = (s: BrainMe): void => {
    const groundY = K.floorY - K.rs;
    if (s.onGround && s.vy >= 0 && s.y >= groundY - 1e-6) {
      s.vy = 0;
      s.y = groundY;
      const dv = K.friction * H;
      s.vx = Math.abs(s.vx) <= dv ? 0 : s.vx - Math.sign(s.vx) * dv;
    } else {
      s.onGround = false;
      s.vy += K.pg * H;
      s.vx *= 1 - K.pdrag * H;
      s.vy *= 1 - K.pdrag * H;
    }
    s.x += s.vx * H;
    s.y += s.vy * H;
    if (s.x < inp.lo) {
      s.x = inp.lo;
      if (s.vx < 0) s.vx = 0;
    } else if (s.x > inp.hi) {
      s.x = inp.hi;
      if (s.vx > 0) s.vx = 0;
    }
    if (s.y < K.rs) {
      s.y = K.rs;
      if (s.vy < 0) s.vy = 0;
    }
    if (s.y >= groundY) {
      s.y = groundY;
      s.vy = 0;
      s.onGround = true;
      s.boosts = 1;
    }
  };
  const capSlime = (s: BrainMe): void => {
    s.vx = clamp(s.vx, -K.maxVx, K.maxVx);
    if (s.vy < -K.jumpMax) s.vy = -K.jumpMax;
    const sp = Math.hypot(s.vx, s.vy);
    if (sp > K.maxSpeed) {
      s.vx *= K.maxSpeed / sp;
      s.vy *= K.maxSpeed / sp;
    }
  };
  /** The swipe rules of packages/sim applySwipe. (wx, wy) = world swipe velocity. */
  const applySwipe = (s: BrainMe, wx: number, wy: number): number => {
    const len = Math.hypot(wx, wy);
    const power = len > K.sMin ? clamp((len - K.sMin) / (K.sMax - K.sMin), 0, 1) : 0;
    const imp = K.iMin + (K.iMax - K.iMin) * power;
    const ux = wx / len;
    const uy = wy / len;
    const steep = -uy > Math.sin(K.jumpAngle);
    if (s.onGround) {
      if (steep) {
        // v2.2: launch ALONG the swipe direction; the whole impulse vector is scaled down if its upward part exceeds the cap
        const up = -uy * imp;
        const k = up > K.jumpMax ? K.jumpMax / up : 1;
        s.vx += ux * imp * k;
        s.vy = -clamp(up * k, K.jumpMin, K.jumpMax);
        s.onGround = false;
        s.boosts = 1;
      } else {
        s.vx += ux * imp;
      }
    } else {
      s.vx += ux * imp * K.steer;
      if (uy > 0) s.vy += uy * imp * K.dive;
      else if (steep && s.boosts > 0) {
        s.vy = Math.min(s.vy, -K.boost * clamp(-uy * imp, K.jumpMin, K.jumpMax));
        s.boosts -= 1;
      }
    }
    capSlime(s);
    return power;
  };

  // ---- observation -> now (advance by the lead) ----
  const steps0 = Math.round(inp.lead * 60);
  const ball0 = adv(inp.ball, steps0);
  const me0: BrainMe = { ...inp.me };
  for (let i = 0; i < steps0; i++) slimeStep(me0);

  const tgtX = inp.aim === 1 ? 0 : inp.mateX;
  const maxUpAt = (y: number): number => {
    const rise = y + K.apex;
    return rise <= 0 ? 0 : Math.min(K.maxUp, Math.sqrt(2 * K.g * rise));
  };
  /** Where a ball leaving at (x, y) with velocity (vx, vy) goes: score it for the wanted aim. -Infinity = bad. */
  const outcome = (x: number, y: number, vx: number, vy: number): number => {
    let b: BrainBody = { x, y, vx, vy };
    const netL = K.netX - K.netHalf - K.rb;
    const netR = K.netX + K.netHalf + K.rb;
    let minClear = Infinity;
    for (let i = 0; i < 300; i++) {
      b = adv(b, 1);
      if (b.x > netL && b.x < netR) {
        if (inp.aim === 1) minClear = Math.min(minClear, K.netTopY - b.y);
        else return -Infinity; // passing back must stay on our side
      }
      if (b.y + K.rb >= K.floorY) {
        const onOwnSide = (b.x < K.netX) === (inp.dir === 1);
        if (inp.aim === 1) {
          if (onOwnSide || !Number.isFinite(minClear)) return -Infinity;
          // cleared the net? prefer a safe margin and a landing in the middle of the far half
          if (minClear < 4) return -Infinity;
          const far = inp.dir === 1 ? K.width - b.x : b.x;
          return Math.min(minClear, 40) + Math.min(far, 120) * 0.2 + (i < 25 ? -30 : 0);
        }
        // pass back: it should come down near the mate (reachable) and on our side
        if (!onOwnSide) return -Infinity;
        return -Math.abs(b.x - tgtX);
      }
    }
    return -Infinity;
  };

  // ---- hit candidates ----
  let best: { vx: number; vy: number; tc: number; score: number } | null = null;
  // swipe speeds span the sim's power range (SWIPE_MIN_SPEED..SWIPE_MAX_SPEED = 80..500 mm/s)
  const speeds = [inp.swipeSpeed, 250, 400, 150];
  for (let deg = 5; deg <= 175; deg += 5) {
    const a = (deg * Math.PI) / 180;
    // team frame: deg 0 = toward the net, 90 = straight up, 180 = away from the net
    const wx = Math.cos(a) * inp.dir;
    const wy = -Math.sin(a);
    for (const sp of speeds) {
      const s: BrainMe = { ...me0 };
      const power = applySwipe(s, wx * sp, wy * sp);
      let b = ball0;
      let tc = -1;
      for (let i = 0; i < K.swingTicks; i++) {
        slimeStep(s);
        b = adv(b, 1);
        if (Math.hypot(b.x - s.x, b.y - s.y) < inp.reach) {
          tc = i / 60;
          break;
        }
      }
      if (tc < 0 || tc > inp.fireWithin) continue;
      const hs = K.hitMin + (K.hitMax - K.hitMin) * power;
      let hvx = wx * hs + K.carry * s.vx;
      let hvy = wy * hs + K.carry * s.vy;
      const mag = Math.hypot(hvx, hvy);
      let k = 1;
      if (mag > K.maxBall) k = K.maxBall / mag;
      const up = maxUpAt(b.y);
      if (-hvy * k > up) k = up / -hvy;
      hvx *= k;
      hvy *= k;
      // ball is pushed out of the slime along the contact normal; start from the contact point
      const nx = (b.x - s.x) / Math.max(1e-6, Math.hypot(b.x - s.x, b.y - s.y));
      const ny = (b.y - s.y) / Math.max(1e-6, Math.hypot(b.x - s.x, b.y - s.y));
      const sc = outcome(s.x + nx * (K.rs + K.rb), s.y + ny * (K.rs + K.rb), hvx, hvy);
      if (!Number.isFinite(sc)) continue;
      // robustness: prefer the swipes that stay on the ball for several ticks, and calmer slimes
      if (!best || sc > best.score) best = { vx: wx * sp, vy: wy * sp, tc, score: sc };
    }
  }
  if (best) return { kind: 'hit', vx: best.vx, vy: best.vy, tc: best.tc, score: best.score };

  // ---- positioning: glide under the point where the ball comes down ----
  const hitY = K.floorY - K.rs - (K.rs + K.rb) * 0.9;
  let t = 0;
  const dy = hitY - ball0.y;
  if (dy > 0) t = Math.min(2, (-ball0.vy + Math.sqrt(ball0.vy * ball0.vy + 2 * K.g * dy)) / K.g);
  const bx = adv(ball0, Math.round(t * 60)).x;
  const aimOff = inp.aim === 1 ? 6 : 0;
  const goal = clamp(bx - inp.dir * aimOff * inp.aim, inp.homeLo, inp.homeHi);
  if (me0.onGround) {
    const dist = Math.abs(goal - me0.x);
    if (dist > 4) {
      const want = Math.sign(goal - me0.x) * Math.sqrt(2 * K.friction * dist);
      const dv = want - me0.vx;
      if (Math.abs(dv) >= K.iMin * 0.9) {
        const power = clamp((Math.abs(dv) - K.iMin) / (K.iMax - K.iMin), 0, 1);
        const mv = Math.sign(dv) * (K.sMin + 1 + power * (K.sMax - K.sMin));
        // a move swipe opens a swing as well: do not move if that swing would touch the ball (it would be hit blindly)
        const s: BrainMe = { ...me0 };
        applySwipe(s, mv, 0);
        let b = ball0;
        for (let i = 0; i < K.swingTicks; i++) {
          slimeStep(s);
          b = adv(b, 1);
          if (Math.hypot(b.x - s.x, b.y - s.y) < K.rs + K.rb + 3) return { kind: 'wait' };
        }
        return { kind: 'move', vx: mv, vy: 0 };
      }
    }
  }
  return { kind: 'wait' };
}
