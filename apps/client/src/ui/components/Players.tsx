import type { CSSProperties } from 'react';
import type { Team } from '@mobop/sim';
import { ASSETS, type AvatarId } from '../../assets/manifest.js';
import { Icon } from './Text.js';

const teamKey = (t: Team) => (t === 0 ? 'coral' : 'cyan');

export interface AvatarProps {
  avatar: AvatarId;
  team: Team | null;
  size?: number;
}

/** Friend head in a team-coloured ring (approved `avatar()`): ink outline, team ring, cream disc. */
export function Avatar({ avatar, team, size = 48 }: AvatarProps) {
  const style = { '--ad': `${size}px`, '--ring': team === null ? 'var(--cream-300)' : `var(--${teamKey(team)}-500)` } as CSSProperties;
  return (
    <span className="avatar" style={style}>
      <span className="avatar__disc">
        <img src={ASSETS.characters.avatars[avatar].url} alt="" draggable={false} />
      </span>
    </span>
  );
}

export function ReadyBadge({ ready }: { ready: boolean }) {
  return ready ? (
    <span className="ready-badge ready-badge--on" aria-label="Ready">
      <Icon name="check" size={20} color="ink" />
    </span>
  ) : (
    <span className="ready-badge ready-badge--off" aria-label="Waiting">
      <i />
      <i />
      <i />
    </span>
  );
}

export interface TeamChipProps {
  team: Team;
  onClick?: () => void;
  disabled?: boolean;
}

/** CORAL / CYAN chip. Tappable on your own row to switch team. */
export function TeamChip({ team, onClick, disabled }: TeamChipProps) {
  const label = team === 0 ? 'CORAL' : 'CYAN';
  if (!onClick) return <span className={`team-chip team-chip--${teamKey(team)}`}>{label}</span>;
  // The 70 x 24 chip sits inside an invisible 82 x 56 button (touch target), drawn exactly where the bare chip is.
  return (
    <button type="button" className="team-chip-hit" onClick={onClick} disabled={disabled} aria-label={`Team ${label}, tap to switch`} data-testid="team-chip">
      <span className={`team-chip team-chip--${teamKey(team)}`}>{label}</span>
    </button>
  );
}

export interface PlayerRowProps {
  name: string;
  avatar: AvatarId;
  team: Team;
  ready: boolean;
  host: boolean;
  you: boolean;
  connected?: boolean;
  onTeamClick?: () => void;
  onReadyClick?: () => void;
  disabled?: boolean;
}

/** Lobby player row (68 px): team stripe, avatar, name, YOU tag, host crown, team chip, ready state. */
export function PlayerRow({ name, avatar, team, ready, host, you, connected = true, onTeamClick, onReadyClick, disabled }: PlayerRowProps) {
  const state = !connected ? 'Away' : ready ? 'Ready' : 'Waiting';
  return (
    <div className={`player-row${you ? ' player-row--you' : ''}`} data-testid="player-row">
      <span className={`player-row__stripe player-row__stripe--${teamKey(team)}`} />
      <span className="player-row__avatar">
        <Avatar avatar={avatar} team={team} size={48} />
      </span>
      <span className="player-row__name">
        <span className="player-row__name-text">{name}</span>
        {you ? <span className="player-row__you">YOU</span> : null}
        {host ? <Icon name="crown" size={18} color="sunny-500" className="player-row__crown" /> : null}
      </span>
      <span className="player-row__chip">
        <TeamChip team={team} {...(onTeamClick ? { onClick: onTeamClick } : {})} disabled={disabled} />
      </span>
      <span className={`player-row__state${ready ? '' : ' player-row__state--dim'}`}>{state}</span>
      {onReadyClick ? (
        <button type="button" className="player-row__badge player-row__badge--button" onClick={onReadyClick} disabled={disabled} aria-label={ready ? 'Not ready' : 'Ready'}>
          <ReadyBadge ready={ready} />
        </button>
      ) : (
        <span className="player-row__badge">
          <ReadyBadge ready={ready} />
        </span>
      )}
    </div>
  );
}

export function EmptySeat() {
  return (
    <div className="empty-seat" data-testid="empty-seat">
      Waiting for a friend…
    </div>
  );
}
