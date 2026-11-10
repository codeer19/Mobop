import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';

/** Light impact on the phone that hit Bloop. No-op on the web build. */
export function hapticLight(): void {
  if (!Capacitor.isNativePlatform()) return;
  Haptics.impact({ style: ImpactStyle.Light }).catch(() => undefined);
}

/** Haptic strength for an impact of power 0..1 (Bumper Bash bumps): light, medium above 0.35, heavy above 0.75. */
export function hapticStyleFor(power: number): 'light' | 'medium' | 'heavy' {
  return power > 0.75 ? 'heavy' : power >= 0.35 ? 'medium' : 'light';
}

/** Impact haptic scaled by power 0..1. No-op on the web build. */
export function hapticImpact(power: number): void {
  if (!Capacitor.isNativePlatform()) return;
  const s = hapticStyleFor(power);
  const style = s === 'heavy' ? ImpactStyle.Heavy : s === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light;
  Haptics.impact({ style }).catch(() => undefined);
}
