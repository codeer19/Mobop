import { afterEach, describe, expect, it, vi } from 'vitest';
import { COUNTDOWN_TICKS, JUMP_AIRTIME_S, buildTrack, type Ghost } from '@mobop/chase-sim';
import { ChaseGesture, TAP_MAX_MS, classifyMove } from '../../src/game/chase-gesture.js';
import { BLEND_MS, ChasePredictor, REJECT_MS } from '../../src/game/chase-prediction.js';
import { countdownShown, drawXOnRect, firstTile, ghostBaseAnim, hangTileCount, markersFor, mayAct, nextSlotOf, phoneRole, CHASE_MM_PER_PX2X, GHOST_DRAW_MARGIN_MM } from '../../src/game/chase-view.js';
import { LocalChaseSource } from '../../src/game/local-chase-source.js';
import { installChaseDebugHook, reportDrawnGhost, setChaseSceneHooks, type MobopChaseDebugHook } from '../../src/game/chase-debug-hook.js';
import { mountChaseCanvas } from '../../src/game/chase-canvas-mount.js';
import type { MountDeps } from '../../src/game/phaser-mount.js';
import { ghostChaseAssets, GHOST_CHASE_META } from '../../src/assets/ghost-chase/manifest.js';
import type { ChaseFrame } from '../../src/net/contract.js';
import { crashPhone, distanceDigits, formatMetres, hudState, playAgainText, readLocalBest, recordLocalBest, startPoll } from '../../src/ui/chase-hud-logic.js';

// 4 phones of 70 mm, 8 mm gap: rects at 0, 78, 156, 234; loop length 312.
const track = buildTrack(
  [0, 1, 2, 3].map((i) => ({ playerId: `p${i}`, widthMm: 70, heightMm: 150 })),
  { gapMm: 8 },
);
const rect = (i: number) => track.rects[i]!;

function frame(o: Partial<ChaseFrame> = {}): ChaseFrame {
  const ghost: Ghost = { x: 30, y: track.floorY, vy: 0, onGround: true, state: 'run', stateTicks: 0, fastFall: false };
  return { tick: 0, phase: 'run', phaseTicks: 100, paused: false, ghost, speed: 80, distance: 0, obstacles: [], activeSlot: 0, graceSlot: null, crashedInto: null, best: 0, ...o };
}

describe('frame -> view: which phone draws the ghost (wrapX)', () => {
  it('draws on the phone whose rect it overlaps, partly across an edge on both neighbours', () => {
    expect(drawXOnRect(track, rect(0), 30, GHOST_DRAW_MARGIN_MM)).toBe(30);
    expect(drawXOnRect(track, rect(1), 30, GHOST_DRAW_MARGIN_MM)).toBeNull();
    // in the gap between phone 1 and 2 (70..78): visible on both edges
    expect(drawXOnRect(track, rect(0), 73, GHOST_DRAW_MARGIN_MM)).toBe(73);
    expect(drawXOnRect(track, rect(1), 73, GHOST_DRAW_MARGIN_MM)).toBe(73);
    expect(drawXOnRect(track, rect(2), 73, GHOST_DRAW_MARGIN_MM)).toBeNull();
  });

  it('unwrapped x: the second lap draws on the same phones', () => {
    expect(drawXOnRect(track, rect(2), 200 + track.length * 3, 0)).toBe(200);
  });

  it('loop seam: near the end of the loop the ghost shows at the last phone right edge AND the first phone left edge', () => {
    const x = track.length - 4; // 308: in the last gap (304..312), 4 mm before phone 1
    expect(drawXOnRect(track, rect(3), x, GHOST_DRAW_MARGIN_MM)).toBe(308);
    expect(drawXOnRect(track, rect(0), x, GHOST_DRAW_MARGIN_MM)).toBe(-4);
    expect(drawXOnRect(track, rect(1), x, GHOST_DRAW_MARGIN_MM)).toBeNull();
    // and just after the wrap, the tail is still visible on the last phone
    // (with the 8 mm gap the last phone ends 10 mm before; a 12 mm wide piece of art still overlaps it)
    expect(drawXOnRect(track, rect(3), track.length + 2, 12)).toBe(track.length + 2);
    expect(drawXOnRect(track, rect(0), track.length + 2, 12)).toBe(2);
    expect(drawXOnRect(track, rect(3), track.length + 2, GHOST_DRAW_MARGIN_MM)).toBeNull();
  });

  it('one phone (practice): the loop seam is on the same phone', () => {
    const solo = buildTrack([{ playerId: 'me', widthMm: 70, heightMm: 150 }], { gapMm: 8 });
    expect(drawXOnRect(solo, solo.rects[0]!, 76, GHOST_DRAW_MARGIN_MM)).toBe(76);
    expect(drawXOnRect(solo, solo.rects[0]!, 77.5, 3)).toBe(77.5 - 78);
  });

  it('active and next-up phones, including the wrap from the last phone to the first', () => {
    expect(phoneRole(frame({ activeSlot: 1 }), 1, 4)).toEqual({ active: true, nextUp: false });
    expect(phoneRole(frame({ activeSlot: 1 }), 2, 4)).toEqual({ active: false, nextUp: true });
    expect(phoneRole(frame({ activeSlot: 1 }), 3, 4)).toEqual({ active: false, nextUp: false });
    expect(phoneRole(frame({ activeSlot: 3 }), 0, 4)).toEqual({ active: false, nextUp: true });
    expect(phoneRole(frame({ activeSlot: 0 }), 0, 1)).toEqual({ active: true, nextUp: false });
    expect(phoneRole(null, 0, 4)).toEqual({ active: false, nextUp: false });
    expect(nextSlotOf(3, 4)).toBe(0);
    expect(nextSlotOf(0, 1)).toBeNull();
  });

  it('mayAct: active, grace, or the server (100 ms ahead) already handed control to this phone', () => {
    const f = frame({ activeSlot: 0, ghost: { ...frame().ghost, x: 72 }, speed: 100 });
    expect(mayAct(f, track, 0)).toBe(true);
    // 72 + 10 = 82 is past the gap middle (74): the server already gave control to phone 2
    expect(mayAct(f, track, 1)).toBe(true);
    expect(mayAct(f, track, 2)).toBe(false);
    expect(mayAct(frame({ activeSlot: 1, graceSlot: 0 }), track, 0)).toBe(true);
    expect(mayAct(frame({ phase: 'countdown' }), track, 0)).toBe(false);
    expect(mayAct(f, track, null)).toBe(false);
  });

  it('seam and loop markers per phone', () => {
    expect(markersFor(0, 4)).toEqual({ left: 'loopEntry', right: 'exit' });
    expect(markersFor(1, 4)).toEqual({ left: 'enter', right: 'exit' });
    expect(markersFor(3, 4)).toEqual({ left: 'enter', right: 'loopExit' });
    expect(markersFor(0, 1)).toEqual({ left: 'loopEntry', right: 'loopExit' });
  });

  it('ghost animation from state', () => {
    const g = frame().ghost;
    expect(ghostBaseAnim(g)).toBe('run');
    expect(ghostBaseAnim({ ...g, onGround: false, vy: -50 })).toBe('jump');
    expect(ghostBaseAnim({ ...g, onGround: false, vy: 20 })).toBe('fall');
    expect(ghostBaseAnim({ ...g, state: 'slide' })).toBe('slide');
    expect(ghostBaseAnim({ ...g, state: 'crash' })).toBe('hit');
  });

  it('countdown 3/2/1/GO', () => {
    expect(countdownShown(frame({ phase: 'countdown', phaseTicks: 0 }))).toBe(3);
    expect(countdownShown(frame({ phase: 'countdown', phaseTicks: 61 }))).toBe(2);
    expect(countdownShown(frame({ phase: 'countdown', phaseTicks: COUNTDOWN_TICKS - 1 }))).toBe(1);
    expect(countdownShown(frame({ phase: 'run', phaseTicks: 5 }))).toBe('go');
    expect(countdownShown(frame({ phase: 'run', phaseTicks: 100 }))).toBeNull();
    expect(countdownShown(frame({ phase: 'countdown', paused: true }))).toBeNull();
  });

  it('art scale: the ghost is 11 mm tall and a ground tile is one 70 mm phone wide', () => {
    expect(GHOST_CHASE_META.ghost.inGameHeightPx2x * CHASE_MM_PER_PX2X).toBeCloseTo(11, 2);
    expect(ghostChaseAssets.ground.width * CHASE_MM_PER_PX2X).toBeCloseTo(70, 1);
    expect(ghostChaseAssets.hangRope.height * CHASE_MM_PER_PX2X).toBeCloseTo(GHOST_CHASE_META.hangTiles.heightMm, 1);
  });

  it('world-anchored tiles line up across phones; hang lines reach the top of the view', () => {
    const a = firstTile(rect(0).x, 70, 5);
    const b = firstTile(rect(1).x, 70, 5);
    expect((a.x + 5) % 70).toBeCloseTo(0);
    expect(((b.x + 5) % 70 + 70) % 70).toBeCloseTo(0);
    expect(b.x).toBeLessThanOrEqual(rect(1).x);
    expect(hangTileCount(100, 0, 7)).toBe(15);
    expect(hangTileCount(100, -20, 7)).toBe(18);
    expect(hangTileCount(-5, 0, 7)).toBe(0);
  });
});

describe('chase gesture: tap = jump, swipe down = slide, one action per touch', () => {
  const px = 6; // canvas px per mm
  it('tap: short and still', () => {
    const g = new ChaseGesture();
    g.down(1, { x: 100, y: 100, t: 0 });
    expect(g.move(1, { x: 103, y: 101, t: 40 }, px)).toBeNull(); // 0.5 mm jitter
    expect(g.up(1, { x: 104, y: 102, t: 90 }, px)).toBe('jump');
    expect(g.activeTouches).toBe(0);
  });

  it('a long press is not a tap', () => {
    const g = new ChaseGesture();
    g.down(1, { x: 100, y: 100, t: 0 });
    expect(g.up(1, { x: 100, y: 100, t: TAP_MAX_MS + 1 }, px)).toBeNull();
  });

  it('swipe down fires as soon as recognised, once, and the lift does not jump', () => {
    const g = new ChaseGesture();
    g.down(7, { x: 100, y: 100, t: 0 });
    expect(g.move(7, { x: 102, y: 115, t: 20 }, px)).toBeNull(); // 2.5 mm
    expect(g.move(7, { x: 104, y: 130, t: 40 }, px)).toBe('slide'); // 5 mm, 8 deg off vertical
    expect(g.move(7, { x: 104, y: 200, t: 60 }, px)).toBeNull();
    expect(g.up(7, { x: 104, y: 220, t: 80 }, px)).toBeNull();
  });

  it('other swipes (sideways, up, diagonal beyond 35 deg) do nothing and consume the touch', () => {
    for (const [dx, dy] of [[40, 0], [0, -40], [-40, 0], [30, 30]] as const) {
      const g = new ChaseGesture();
      g.down(1, { x: 0, y: 0, t: 0 });
      expect(g.move(1, { x: dx, y: dy, t: 30 }, px)).toBeNull();
      expect(g.up(1, { x: 0, y: 0, t: 60 }, px)).toBeNull();
    }
    expect(classifyMove(0, 3.9)).toBe('none');
    expect(classifyMove(Math.tan((34 * Math.PI) / 180) * 5, 5)).toBe('slide');
    expect(classifyMove(Math.tan((36 * Math.PI) / 180) * 5, 5)).toBe('other');
  });

  it('a fast swipe down seen only at the lift is still a slide', () => {
    const g = new ChaseGesture();
    g.down(1, { x: 0, y: 0, t: 0 });
    expect(g.up(1, { x: 0, y: 60, t: 30 }, px)).toBe('slide');
  });

  it('two fingers are two touches', () => {
    const g = new ChaseGesture();
    g.down(1, { x: 0, y: 0, t: 0 });
    g.down(2, { x: 50, y: 50, t: 5 });
    expect(g.move(2, { x: 50, y: 90, t: 20 }, px)).toBe('slide');
    expect(g.up(1, { x: 0, y: 0, t: 50 }, px)).toBe('jump');
  });
});

describe('local jump / slide prediction', () => {
  const floorY = track.floorY;
  const auth = (o: Partial<Ghost> = {}): Ghost => ({ x: 0, y: floorY, vy: 0, onGround: true, state: 'run', stateTicks: 0, fastFall: false, ...o });

  it('jumps at once with chase-sim physics, then blends to the server within BLEND_MS of confirmation', () => {
    const p = new ChasePredictor();
    expect(p.input('jump', 1000, auth())).toBe(true);
    const d1 = p.apply(1100, auth(), floorY);
    expect(d1.y).toBeLessThan(floorY - 5);
    expect(d1.state).toBe('jump');
    // server confirms at 1180 (lower, it started later)
    const server = auth({ y: floorY - 3, vy: -90, onGround: false, state: 'jump' });
    const at = p.apply(1180, server, floorY).y;
    expect(at).toBeLessThan(server.y);
    const half = p.apply(1180 + BLEND_MS / 2, server, floorY).y;
    expect(half).toBeGreaterThan(at);
    expect(p.apply(1180 + BLEND_MS, server, floorY).y).toBe(server.y);
    expect(p.active).toBeNull();
  });

  it('a jump the server ignored blends back to the ground after REJECT_MS', () => {
    const p = new ChasePredictor();
    p.input('jump', 0, auth());
    expect(p.apply(REJECT_MS, auth(), floorY).y).toBeLessThan(floorY);
    expect(p.apply(REJECT_MS + BLEND_MS, auth(), floorY).y).toBe(floorY);
    expect(p.active).toBeNull();
  });

  it('never predicts in the air or after a crash; the server crash always wins', () => {
    const p = new ChasePredictor();
    expect(p.input('jump', 0, auth({ onGround: false }))).toBe(false);
    expect(p.input('slide', 0, auth({ onGround: false }))).toBe(false);
    expect(p.input('jump', 0, auth({ state: 'crash' }))).toBe(false);
    p.input('jump', 0, auth());
    const crashed = p.apply(50, auth({ state: 'crash' }), floorY);
    expect(crashed.state).toBe('crash');
    expect(crashed.y).toBe(floorY);
  });

  it('slide is a pose only until the server slides', () => {
    const p = new ChasePredictor();
    p.input('slide', 0, auth());
    expect(p.apply(30, auth(), floorY).state).toBe('slide');
    expect(p.apply(120, auth({ state: 'slide' }), floorY).state).toBe('slide');
    expect(p.apply(120 + BLEND_MS, auth({ state: 'slide' }), floorY).state).toBe('slide');
    expect(p.active).toBeNull();
  });

  it('predicted landing after the airtime', () => {
    const p = new ChasePredictor();
    p.input('jump', 0, auth());
    // server never confirmed, but before REJECT_MS a full airtime cannot pass (0.6 s > 0.5 s): still airborne
    expect(JUMP_AIRTIME_S * 1000).toBeGreaterThan(REJECT_MS);
    expect(p.apply(REJECT_MS - 1, auth(), floorY).onGround).toBe(false);
  });
});

describe('LocalChaseSource (practice)', () => {
  it('counts down, runs, jumps on tap and ends on a crash with the best kept', () => {
    const s = new LocalChaseSource({ widthMm: 70, heightMm: 150, seed: 3 });
    expect(s.localSlot()).toBe(0);
    expect(s.track().rects).toHaveLength(1);
    for (let i = 0; i < COUNTDOWN_TICKS + 2; i++) s.advance();
    expect(s.simState().phase).toBe('run');
    s.jump();
    s.advance();
    expect(s.simState().ghost.onGround).toBe(false);
    const evs = s.drainEvents().map((e) => e.event.type);
    expect(evs).toContain('go');
    expect(evs).toContain('jump');
    // idle until a crash
    for (let i = 0; i < 60 * 120 && s.simState().phase !== 'over'; i++) s.advance();
    expect(s.simState().phase).toBe('over');
    const end = s.drainEvents().find((e) => e.event.type === 'runEnd');
    expect(end).toBeTruthy();
    expect(s.latest().best).toBeGreaterThan(0);
    const best = s.latest().best;
    s.restart();
    expect(s.latest().phase).toBe('countdown');
    expect(s.latest().best).toBe(best);
    expect(s.drainEvents()).toEqual([]);
  });

  it('sample() advances on the caller clock and interpolates', () => {
    const s = new LocalChaseSource({ widthMm: 70, heightMm: 150 });
    s.sample(0);
    const f = s.sample(1000);
    expect(f.tick).toBeGreaterThan(10);
  });
});

describe('HUD logic', () => {
  it('distance digits and numbers', () => {
    expect(distanceDigits(1234)).toBe('0123');
    expect(distanceDigits(123_456)).toBe('12345');
    expect(formatMetres(12_840)).toBe('1,284');
    expect(playAgainText(3, 4)).toBe('3 of 4 phones want to play again');
    expect(playAgainText(0, 1)).toBeNull();
  });

  it('hud state from the drawn frame', () => {
    expect(hudState(frame({ activeSlot: 1, distance: 505 }), 2, 4)).toEqual({ digits: '0050', active: false, nextUp: true, countdown: null });
    expect(hudState(frame({ activeSlot: 2, phase: 'countdown', phaseTicks: 0 }), 2, 4)).toMatchObject({ active: true, countdown: 3 });
  });

  it('crash phone: from the event, else from the obstacle hit in latest()', () => {
    expect(crashPhone(null, track, 2)).toBe(3);
    const latest = frame({ crashedInto: 9, obstacles: [{ id: 9, kind: 'crate', x: 160 + track.length }] });
    expect(crashPhone(latest, track, null)).toBe(3);
    expect(crashPhone(frame({ ghost: { ...frame().ghost, x: 240 } }), track, null)).toBe(4);
  });

  it('local best in storage', () => {
    const mem = new Map<string, string>();
    const st = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    expect(readLocalBest(st)).toBe(0);
    expect(recordLocalBest(st, 500)).toBe(500);
    expect(recordLocalBest(st, 200)).toBe(500);
    expect(readLocalBest(st)).toBe(500);
    expect(readLocalBest(null)).toBe(0);
  });
});

describe('unmount cleanup', () => {
  afterEach(() => vi.useRealTimers());

  function fakeDeps() {
    const inner = { className: '', style: { width: '', height: '' }, removed: false, remove() {
      this.removed = true;
    } };
    const observer = { observed: 0, disconnected: false, observe() {
      this.observed++;
    }, disconnect() {
      this.disconnected = true;
    } };
    const deps: MountDeps = { createElement: () => inner, createObserver: () => observer, devicePixelRatio: 2 };
    const host = { style: { setProperty: vi.fn() }, appended: [] as unknown[], appendChild(el: never) {
      this.appended.push(el);
    }, getBoundingClientRect: () => ({ width: 390, height: 844 }) };
    return { inner, observer, deps, host };
  }

  it('mounting then unmounting the chase canvas destroys the Phaser game, detaches hooks and leaves no timers', () => {
    vi.useFakeTimers();
    const { inner, observer, deps, host } = fakeDeps();
    const source = new LocalChaseSource({ widthMm: 70, heightMm: 150 });
    const game = { destroyed: null as boolean | null, destroy(r: boolean) {
      this.destroyed = r;
    }, scale: { refresh: vi.fn() } };
    const onFrame = vi.fn();
    const onEvent = vi.fn();
    const hookHost: { __mobopChase?: MobopChaseDebugHook } = {};
    const uninstall = installChaseDebugHook(source, hookHost);
    let sceneCb: Parameters<Parameters<typeof mountChaseCanvas>[2]>[1] | null = null;
    const dispose = mountChaseCanvas(host, { source, onEvent, onFrame }, (_inner, cb) => {
      sceneCb = cb;
      // what ChaseScene.create() does
      setChaseSceneHooks({ action: () => undefined, frame: () => null });
      reportDrawnGhost({ ghostX: 1, ghostY: 2, visible: true });
      return game;
    }, deps);
    expect(inner.style.width).toBe('780px');
    expect(observer.observed).toBe(1);
    expect(hookHost.__mobopChase?.drawn()).toEqual({ ghostX: 1, ghostY: 2, visible: true });

    dispose();
    expect(game.destroyed).toBe(true);
    expect(observer.disconnected).toBe(true);
    expect(inner.removed).toBe(true);
    // the old scene can no longer reach React or the debug hook
    sceneCb!.onFrame(null);
    sceneCb!.onEvent({ tick: 1, event: { type: 'go' } });
    expect(onEvent).not.toHaveBeenCalled();
    expect(onFrame).toHaveBeenCalledTimes(1); // the final null from dispose
    expect(hookHost.__mobopChase?.drawn()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    dispose(); // idempotent
    uninstall();
    expect(hookHost.__mobopChase).toBeUndefined();
  });

  it('the HUD poll stops with no timer left', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const stop = startPoll(fn, 100, { setInterval: (f, ms) => setInterval(f, ms), clearInterval: (id) => clearInterval(id as ReturnType<typeof setInterval>) });
    vi.advanceTimersByTime(350);
    expect(fn).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(1);
    stop();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(500);
    expect(fn).toHaveBeenCalledTimes(3);
  });
});

describe('mountPhaserGame: zero-size resize (e2e F-3 "Framebuffer status: Incomplete Attachment")', () => {
  it('ignores a resize while the host measures 0 x 0 and resizes again once it has a size', async () => {
    const { mountPhaserGame } = await import('../../src/game/phaser-mount.js');
    let size = { width: 390, height: 844 };
    let onResize: () => void = () => undefined;
    const inner = { className: '', style: { width: '', height: '' }, remove: vi.fn() };
    const refresh = vi.fn();
    const host = { style: { setProperty: vi.fn() }, appendChild: vi.fn(), getBoundingClientRect: () => size };
    const deps: MountDeps = {
      createElement: () => inner,
      createObserver: (cb) => {
        onResize = cb;
        return { observe: vi.fn(), disconnect: vi.fn() };
      },
      devicePixelRatio: 2,
    };
    const dispose = mountPhaserGame(host, () => ({ destroy: vi.fn(), scale: { refresh } }), deps);
    expect(inner.style.width).toBe('780px');
    size = { width: 0, height: 0 };
    onResize();
    expect(refresh).not.toHaveBeenCalled();
    expect(inner.style.width).toBe('780px');
    size = { width: 360, height: 800 };
    onResize();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(inner.style.width).toBe('720px');
    dispose();
  });
});
