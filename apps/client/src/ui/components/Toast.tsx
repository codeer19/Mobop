import type { Team } from '@mobop/sim';
import type { AvatarId } from '../../assets/manifest.js';
import { splitToasts } from '../lobby-logic.js';
import { Avatar } from './Players.js';
import { Icon } from './Text.js';

export interface ToastItem {
  id: number;
  text: string;
  avatar?: AvatarId;
  team?: Team;
  error?: boolean;
  /** A "joined / left the room" toast (cleared when the screen changes). */
  roster?: boolean;
}

function Toast({ t }: { t: ToastItem }) {
  return (
    <div className={`toast${t.error ? ' toast--error' : ''}`} data-testid="toast">
      {t.avatar ? (
        <Avatar avatar={t.avatar} team={t.team ?? null} size={36} />
      ) : (
        <span className="toast__icon">
          <Icon name={t.error ? 'close' : 'check'} size={20} color="cream-50" />
        </span>
      )}
      <span className="toast__text">{t.text}</span>
    </div>
  );
}

/**
 * Toasts (cream pill with avatar or icon). Errors sit at the top under the status bar (y = 56);
 * everything else sits above the bottom primary button row. At most 2 per stack, newest last.
 */
export function ToastStack({ items }: { items: readonly ToastItem[] }) {
  const { top, bottom } = splitToasts(items);
  return (
    <>
      <div className="toast-stack toast-stack--top" aria-live="assertive">
        {top.map((t) => (
          <Toast key={t.id} t={t} />
        ))}
      </div>
      <div className="toast-stack" aria-live="polite">
        {bottom.map((t) => (
          <Toast key={t.id} t={t} />
        ))}
      </div>
    </>
  );
}
