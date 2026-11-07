/** QA-15: identical toasts collapse into one (docs/qa/2026-11-07-report.md, regression pass). */
import { describe, expect, it } from 'vitest';
import { pushToast, splitToasts } from '../../src/ui/lobby-logic.js';

type T = { id: number; text: string; error?: boolean };
const full = (id: number): T => ({ id, text: 'That room is full.', error: true });

describe('pushToast (QA-15)', () => {
  it('appends a toast with new text', () => {
    const r = pushToast<T>([], full(1), 4);
    expect(r).toEqual({ list: [full(1)], refreshedId: null });
  });

  it('three identical error toasts leave one pill and refresh its id', () => {
    let list: T[] = [];
    let nextId = 1;
    const refreshed: (number | null)[] = [];
    for (let i = 0; i < 3; i++) {
      const r = pushToast(list, full(nextId), 4);
      if (r.refreshedId === null) nextId++;
      refreshed.push(r.refreshedId);
      list = r.list;
    }
    expect(list).toEqual([full(1)]);
    expect(refreshed).toEqual([null, 1, 1]);
    expect(splitToasts(list).top).toHaveLength(1);
  });

  it('a duplicate moves to the newest slot so it is drawn, keeping its id', () => {
    const list: T[] = [full(1), { id: 2, text: 'No room with that code.', error: true }, { id: 3, text: 'Offline', error: true }];
    const r = pushToast(list, full(4), 4);
    expect(r.refreshedId).toBe(1);
    expect(r.list.map((x) => x.id)).toEqual([2, 3, 1]);
    expect(splitToasts(r.list).top.map((x) => x.id)).toEqual([3, 1]);
  });

  it('different texts still stack, capped at max', () => {
    let list: T[] = [];
    for (let i = 1; i <= 6; i++) list = pushToast(list, { id: i, text: `t${i}` }, 4).list;
    expect(list.map((x) => x.id)).toEqual([3, 4, 5, 6]);
  });

  it('does not mutate the input list', () => {
    const list: T[] = [full(1)];
    pushToast(list, full(2), 4);
    pushToast(list, { id: 3, text: 'other' }, 4);
    expect(list).toEqual([full(1)]);
  });
});
