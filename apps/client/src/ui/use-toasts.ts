import { useCallback, useEffect, useRef, useState } from 'react';
import type { ToastItem } from './components/Toast.js';
import { pushToast } from './lobby-logic.js';

const TOAST_MS = 2600;
/** Queue length; at most MAX_VISIBLE_TOASTS per stack are drawn (lobby-logic). */
const MAX_TOASTS = 4;

export interface Toasts {
  toasts: ToastItem[];
  /** Adds a toast. A toast whose text is already queued refreshes that toast's timer instead (QA-15). */
  push: (t: Omit<ToastItem, 'id'>) => void;
  /** Drops queued "joined / left" toasts (the screen changed, they no longer apply). */
  clearRoster: () => void;
}

export function useToasts(): Toasts {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  // Mirror of `toasts` so push can decide synchronously (several pushes may land before a render).
  const list = useRef<ToastItem[]>([]);
  const next = useRef(1);
  const timers = useRef(new Map<number, number>());
  useEffect(() => {
    const map = timers.current;
    return () => map.forEach((t) => window.clearTimeout(t));
  }, []);

  const commit = useCallback((items: ToastItem[]) => {
    list.current = items;
    setToasts(items);
    // Forget timers of toasts that fell out of the queue.
    for (const [id, timer] of timers.current) {
      if (!items.some((x) => x.id === id)) {
        window.clearTimeout(timer);
        timers.current.delete(id);
      }
    }
  }, []);

  const push = useCallback(
    (t: Omit<ToastItem, 'id'>) => {
      const res = pushToast(list.current, { ...t, id: next.current }, MAX_TOASTS);
      const id = res.refreshedId ?? next.current++;
      commit(res.list);
      const old = timers.current.get(id);
      if (old !== undefined) window.clearTimeout(old);
      const timer = window.setTimeout(() => {
        timers.current.delete(id);
        commit(list.current.filter((x) => x.id !== id));
      }, TOAST_MS);
      timers.current.set(id, timer);
    },
    [commit],
  );

  const clearRoster = useCallback(() => {
    if (list.current.some((x) => x.roster)) commit(list.current.filter((x) => !x.roster));
  }, [commit]);

  return { toasts, push, clearRoster };
}
