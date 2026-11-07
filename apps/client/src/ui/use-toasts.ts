import { useCallback, useEffect, useRef, useState } from 'react';
import type { ToastItem } from './components/Toast.js';

const TOAST_MS = 2600;
const MAX_TOASTS = 3;

export function useToasts(): { toasts: ToastItem[]; push: (t: Omit<ToastItem, 'id'>) => void } {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const next = useRef(1);
  const timers = useRef(new Set<number>());
  useEffect(() => {
    const set = timers.current;
    return () => set.forEach((t) => window.clearTimeout(t));
  }, []);
  const push = useCallback((t: Omit<ToastItem, 'id'>) => {
    const id = next.current++;
    setToasts((list) => [...list, { ...t, id }].slice(-MAX_TOASTS));
    const timer = window.setTimeout(() => {
      timers.current.delete(timer);
      setToasts((list) => list.filter((x) => x.id !== id));
    }, TOAST_MS);
    timers.current.add(timer);
  }, []);
  return { toasts, push };
}
