/**
 * Cosmetic local prediction of the ghost's jump / slide on the phone in control (decision 0008, "Network
 * and prediction"). The pose starts at once; the server's interpolated state takes over within
 * BLEND_MS of confirming it. Never moves obstacles and never decides a crash: the authoritative ghost
 * (crash included) always wins. Pure: time comes in as arguments.
 */
import { GRAVITY, JUMP_AIRTIME_S, JUMP_SPEED, type Ghost, type GhostState } from '@mobop/chase-sim';

/** Blend from the predicted to the authoritative ghost over this long once the server confirmed it. */
export const BLEND_MS = 100;
/** No confirmation within this long: the server ignored the input; blend back to the server's ghost. */
export const REJECT_MS = 500;

export interface DrawnGhost {
  y: number;
  vy: number;
  onGround: boolean;
  state: GhostState;
}

type Kind = 'jump' | 'slide';

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

export class ChasePredictor {
  private kind: Kind | null = null;
  private startMs = 0;
  /** When the authoritative ghost first showed the action (null: not yet). */
  private confirmMs: number | null = null;
  /** Reused output (no allocation per frame). */
  private readonly out: DrawnGhost = { y: 0, vy: 0, onGround: true, state: 'run' };

  get active(): Kind | null {
    return this.kind;
  }

  /** A local tap / swipe down on the phone in control. Returns whether a pose was predicted. */
  input(kind: Kind, nowMs: number, auth: Pick<Ghost, 'onGround' | 'state'>): boolean {
    if (auth.state === 'crash' || this.kind === 'jump') return false;
    if (kind === 'jump' && !auth.onGround) return false;
    // A swipe down in the air is a fast fall on the server; not predicted.
    if (kind === 'slide' && !auth.onGround) return false;
    this.kind = kind;
    this.startMs = nowMs;
    this.confirmMs = null;
    return true;
  }

  reset(): void {
    this.kind = null;
    this.confirmMs = null;
  }

  /** The ghost to draw now, given the authoritative (interpolated) ghost. */
  apply(nowMs: number, auth: Pick<Ghost, 'y' | 'vy' | 'onGround' | 'state'>, floorY: number): DrawnGhost {
    const o = this.out;
    o.y = auth.y;
    o.vy = auth.vy;
    o.onGround = auth.onGround;
    o.state = auth.state;
    const kind = this.kind;
    if (!kind || auth.state === 'crash') {
      this.kind = null;
      return o;
    }
    if (this.confirmMs === null && (kind === 'jump' ? !auth.onGround || auth.state === 'jump' : auth.state === 'slide')) this.confirmMs = nowMs;
    const t = (nowMs - this.startMs) / 1000;
    let k = 0;
    if (this.confirmMs !== null) k = (nowMs - this.confirmMs) / BLEND_MS;
    else if (nowMs - this.startMs > REJECT_MS) k = (nowMs - this.startMs - REJECT_MS) / BLEND_MS;
    if (k >= 1) {
      this.kind = null;
      return o;
    }
    if (kind === 'slide') {
      // pose only: forward speed and height are unchanged by a slide
      if (this.confirmMs === null) o.state = 'slide';
      return o;
    }
    const air = Math.min(t, JUMP_AIRTIME_S);
    const predY = Math.min(floorY, floorY - (JUMP_SPEED * air - 0.5 * GRAVITY * air * air));
    const predVy = -JUMP_SPEED + GRAVITY * air;
    const onGround = t >= JUMP_AIRTIME_S;
    o.y = lerp(predY, auth.y, Math.max(0, k));
    o.vy = lerp(predVy, auth.vy, Math.max(0, k));
    o.onGround = k > 0.5 ? auth.onGround : onGround;
    o.state = k > 0.5 ? auth.state : onGround ? 'run' : 'jump';
    return o;
  }
}
