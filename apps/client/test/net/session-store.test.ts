import { describe, expect, it } from 'vitest';
import { SESSION_STORAGE_KEY, SessionStore, memoryStorage } from '../../src/net/session-store.js';

const token = (c: string) => c.repeat(32);

describe('SessionStore', () => {
  it('stores sessions per room code under mobop.session', () => {
    const storage = memoryStorage();
    const s = new SessionStore(storage);
    s.put({ code: 'ABCD', playerId: 'p1', seatToken: token('a'), name: 'Ana' });
    s.put({ code: 'WXYZ', playerId: 'p2', seatToken: token('b'), name: 'Ben' });
    expect(s.get('ABCD')?.seatToken).toBe(token('a'));
    expect(new SessionStore(storage).get('WXYZ')?.name).toBe('Ben');
    expect(JSON.parse(storage.getItem(SESSION_STORAGE_KEY) ?? '{}')).toHaveProperty('ABCD');
    s.remove('ABCD');
    expect(s.get('ABCD')).toBeNull();
    s.remove('WXYZ');
    expect(storage.getItem(SESSION_STORAGE_KEY)).toBeNull();
  });

  it('keeps only the 5 most recent rooms', () => {
    const s = new SessionStore(memoryStorage());
    const codes = ['AAAA', 'BBBB', 'CCCC', 'DDDD', 'EEEE', 'FFFF'];
    codes.forEach((code, i) => s.put({ code, playerId: `p${i}`, seatToken: token('c'), name: 'x' }));
    expect(s.get('AAAA')).toBeNull();
    expect(s.get('FFFF')?.playerId).toBe('p5');
  });

  it('ignores corrupt or tampered storage', () => {
    const storage = memoryStorage();
    storage.setItem(SESSION_STORAGE_KEY, '{not json');
    expect(new SessionStore(storage).get('ABCD')).toBeNull();
    storage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify({ ABCD: { code: 'ABCD', playerId: 'p1', seatToken: 'short', name: 'x' } }),
    );
    expect(new SessionStore(storage).get('ABCD')).toBeNull();
  });
});
