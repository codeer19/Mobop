import { describe, expect, it } from 'vitest';
import { SOUND_KEY, Sfx, readSound, writeSound, type AudioLike } from '../../src/game/sfx.js';

function memStore(init: Record<string, string> = {}) {
  const data = new Map(Object.entries(init));
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
}

/** Minimal fake of the Web Audio nodes Sfx touches. */
function fakeAudio(state = 'running'): { ctx: AudioLike; created: () => number } {
  let nodes = 0;
  const param = { setValueAtTime: () => undefined, exponentialRampToValueAtTime: () => undefined };
  const node = () => {
    nodes++;
    const n = { connect: (x: unknown) => x ?? n, start: () => undefined, stop: () => undefined, frequency: param, gain: param, type: '', buffer: null };
    return n;
  };
  const ctx = {
    currentTime: 0,
    state,
    sampleRate: 8000,
    destination: {},
    resume: async () => undefined,
    createOscillator: node,
    createGain: node,
    createBufferSource: node,
    createBiquadFilter: node,
    createBuffer: (_c: number, len: number) => ({ getChannelData: () => new Float32Array(len) }),
  } as unknown as AudioLike;
  return { ctx, created: () => nodes };
}

describe('sound toggle (localStorage mobop.sound)', () => {
  it('is on by default and persists on/off', () => {
    const s = memStore();
    expect(readSound(s)).toBe(true);
    writeSound(s, false);
    expect(s.data.get(SOUND_KEY)).toBe('0');
    expect(readSound(s)).toBe(false);
    writeSound(s, true);
    expect(readSound(s)).toBe(true);
    expect(readSound(null)).toBe(true);
  });
});

describe('Sfx gating', () => {
  it('creates no AudioContext and plays nothing while sound is off', () => {
    let made = 0;
    const sfx = new Sfx(
      () => memStore({ [SOUND_KEY]: '0' }),
      () => {
        made++;
        return fakeAudio().ctx;
      },
    );
    sfx.unlock();
    sfx.hit(1);
    expect(made).toBe(0);
    expect(sfx.played).toBe(0);
  });

  it('plays nothing before the first touch unlocks audio', () => {
    const a = fakeAudio();
    const sfx = new Sfx(() => memStore(), () => a.ctx);
    sfx.hit(0.5);
    sfx.floor();
    expect(sfx.played).toBe(0);
    sfx.unlock();
    sfx.hit(0.5);
    sfx.bump();
    sfx.thud();
    sfx.floor();
    sfx.point(true);
    sfx.blip();
    sfx.go();
    expect(sfx.played).toBe(7);
    expect(a.created()).toBeGreaterThan(7);
  });

  it('stops playing when the toggle is switched off after unlocking, and while the context is suspended', () => {
    const store = memStore();
    const sfx = new Sfx(() => store, () => fakeAudio().ctx);
    sfx.unlock();
    writeSound(store, false);
    sfx.hit(1);
    expect(sfx.played).toBe(0);
    const suspended = new Sfx(() => memStore(), () => fakeAudio('suspended').ctx);
    suspended.unlock();
    suspended.hit(1);
    expect(suspended.played).toBe(0);
  });
});
