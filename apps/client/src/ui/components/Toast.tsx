import type { Team } from '@mobop/sim';
import type { AvatarId } from '../../assets/manifest.js';
import { Avatar } from './Players.js';
import { Icon } from './Text.js';

export interface ToastItem {
  id: number;
  text: string;
  avatar?: AvatarId;
  team?: Team;
  error?: boolean;
}

/** Stack of toasts (cream pill with avatar), shown at the top of the screen. */
export function ToastStack({ items }: { items: readonly ToastItem[] }) {
  return (
    <div className="toast-stack" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast${t.error ? ' toast--error' : ''}`} data-testid="toast">
          {t.avatar ? (
            <Avatar avatar={t.avatar} team={t.team ?? null} size={36} />
          ) : (
            <span className="toast__icon">
              <Icon name={t.error ? 'close' : 'check'} size={20} color="cream-50" />
            </span>
          )}
          <span className="toast__text">{t.text}</span>
        </div>
      ))}
    </div>
  );
}
