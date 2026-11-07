/*
 * Lightweight procedural sound effects (Web Audio, no audio files). The menu Sound toggle is stored in
 * localStorage `mobop.sound` ('1' on, '0' off, default on). Nothing is created until unlock() runs
 * inside a user gesture (first touch), so browsers never block or warn about autoplay.
 */

export const SOUND_KEY = 'mobop.sound';

interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function readSound(store: KeyValueStore | null): boolean {
  try {
    return store?.getItem(SOUND_KEY) !== '0';
  } catch {
    return true;
  }
}

export function writeSound(store: KeyValueStore | null, on: boolean): void {
  try {
    store?.setItem(SOUND_KEY, on ? '1' : '0');
  } catch {
    // storage disabled: the toggle still works for this session
  }
}

/** The subset of AudioContext used here (lets tests pass a fake). */
export interface AudioLike {
  readonly currentTime: number;
  readonly state: string;
  readonly destination: AudioNode;
  resume(): Promise<void>;
  createOscillator(): OscillatorNode;
  createGain(): GainNode;
  createBufferSource(): AudioBufferSourceNode;
  createBuffer(channels: number, length: number, sampleRate: number): AudioBuffer;
  createBiquadFilter(): BiquadFilterNode;
  readonly sampleRate: number;
}

export type AudioFactory = () => AudioLike | null;

const defaultFactory: AudioFactory = () => {
  const w = globalThis as unknown as { AudioContext?: new () => AudioLike; webkitAudioContext?: new () => AudioLike };
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  try {
    return Ctor ? new Ctor() : null;
  } catch {
    return null;
  }
};

const browserStore = (): KeyValueStore | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

export type SfxName = 'hit' | 'bump' | 'thud' | 'floor' | 'point' | 'blip' | 'go';

export class Sfx {
  private ctx: AudioLike | null = null;
  private noise: AudioBuffer | null = null;
  /** Count of sounds actually scheduled (tests). */
  played = 0;

  constructor(
    private readonly store: () => KeyValueStore | null = browserStore,
    private readonly factory: AudioFactory = defaultFactory,
  ) {}

  enabled(): boolean {
    return readSound(this.store());
  }

  /** Call from a pointer/touch handler. Creates or resumes the AudioContext when sound is on. */
  unlock(): void {
    if (!this.enabled()) return;
    if (!this.ctx) this.ctx = this.factory();
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
  }

  /** A swing hit: brighter and louder with power (0..1). */
  hit(power: number): void {
    const p = clamp01(power);
    this.play('hit', (c, t) => {
      this.tone(c, t, 'triangle', 420 + 380 * p, 160 + 120 * p, 0.09, 0.22 + 0.25 * p);
      this.burst(c, t, 0.05, 0.12 + 0.2 * p, 2400 + 2000 * p);
    });
  }

  /** Passive bump off a slime's body. */
  bump(): void {
    this.play('bump', (c, t) => this.tone(c, t, 'sine', 300, 180, 0.1, 0.2));
  }

  /** Ball against a wall or the net. */
  thud(): void {
    this.play('thud', (c, t) => {
      this.tone(c, t, 'sine', 150, 90, 0.08, 0.18);
      this.burst(c, t, 0.04, 0.08, 900);
    });
  }

  /** Ball touches the floor. */
  floor(): void {
    this.play('floor', (c, t) => {
      this.tone(c, t, 'sine', 110, 45, 0.22, 0.4);
      this.burst(c, t, 0.12, 0.2, 600);
    });
  }

  /** Point jingle: three rising notes (higher for the local team). */
  point(ours: boolean): void {
    this.play('point', (c, t) => {
      const notes = ours ? [523, 659, 784] : [392, 330, 262];
      notes.forEach((f, i) => this.tone(c, t + i * 0.09, 'square', f, f, 0.12, 0.08));
    });
  }

  /** Countdown blip (3, 2, 1). */
  blip(): void {
    this.play('blip', (c, t) => this.tone(c, t, 'square', 660, 660, 0.08, 0.07));
  }

  /** Serve / go: one higher blip. */
  go(): void {
    this.play('go', (c, t) => this.tone(c, t, 'square', 990, 990, 0.14, 0.08));
  }

  private play(_name: SfxName, fn: (c: AudioLike, t: number) => void): void {
    if (!this.enabled() || !this.ctx || this.ctx.state !== 'running') return;
    try {
      fn(this.ctx, this.ctx.currentTime);
      this.played++;
    } catch {
      // audio graph errors must never break the game
    }
  }

  private tone(c: AudioLike, t: number, type: OscillatorType, f0: number, f1: number, dur: number, vol: number): void {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private burst(c: AudioLike, t: number, dur: number, vol: number, cutoff: number): void {
    if (!this.noise) {
      const len = Math.floor(c.sampleRate * 0.25);
      const b = c.createBuffer(1, len, c.sampleRate);
      const d = b.getChannelData(0);
      // deterministic noise (no Math.random needed for a sound texture)
      let s = 12345;
      for (let i = 0; i < len; i++) {
        s = (s * 1103515245 + 12345) & 0x7fffffff;
        d[i] = (s / 0x3fffffff - 1) * (1 - i / len);
      }
      this.noise = b;
    }
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(cutoff, t);
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(c.destination);
    src.start(t);
    src.stop(t + dur + 0.02);
  }
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}

/** The app-wide instance (scene and menu share the toggle through localStorage). */
export const sfx = new Sfx();
