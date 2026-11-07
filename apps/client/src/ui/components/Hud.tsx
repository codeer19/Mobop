import type { CSSProperties } from 'react';
import type { Team } from '@mobop/sim';
import { DisplayText } from './Text.js';
import { paint } from './Surfaces.js';

const teamKey = (t: Team) => (t === 0 ? 'coral' : 'cyan');

export interface ScorePillProps {
  team: Team;
  score: number;
  width?: number;
  height?: number;
  label?: boolean;
}

/** Team score pill with 5 px lip; label (CORAL / CYAN) underneath. */
export function ScorePill({ team, score, width = 84, height = 50, label = true }: ScorePillProps) {
  const style = { '--sw': `${width}px`, '--sh': `${height}px` } as CSSProperties;
  return (
    <div className={`score-pill score-pill--${teamKey(team)}`} style={style} data-testid={`score-${teamKey(team)}`}>
      <span className="score-pill__lip" />
      <span className="score-pill__face">
        <span className="score-pill__gloss" />
        <DisplayText size={height * 0.7} outline={4} drop={3}>
          {String(score)}
        </DisplayText>
      </span>
      {label ? <span className="score-pill__label">{team === 0 ? 'CORAL' : 'CYAN'}</span> : null}
    </div>
  );
}

/** 8 px wider than the approved 104 so "3:00" / "0:00" keep clear of the clock glyph. */
export const TIMER_PILL_WIDTH = 112;

/** Match timer pill with the approved clock glyph. */
export function TimerPill({ text, width = TIMER_PILL_WIDTH, height = 44 }: { text: string; width?: number; height?: number }) {
  const style = { '--tw': `${width}px`, '--th': `${height}px` } as CSSProperties;
  const cy = height / 2;
  return (
    <div className="timer-pill" style={style} data-testid="timer">
      <span className="timer-pill__lip" />
      <span className="timer-pill__face">
        <svg className="timer-pill__clock" width={28} height={28} viewBox={`8 ${cy - 14} 28 28`} aria-hidden>
          <circle cx={22} cy={cy} r={10} style={paint('none', 'var(--grape-500)', { strokeWidth: 3.5 })} />
          <path d={`M22 ${cy - 5}L22 ${cy}L26 ${cy + 2}`} style={paint('none', 'var(--grape-500)', { strokeWidth: 3, strokeLinecap: 'round' })} />
        </svg>
        <DisplayText size={26} fill="grape-500" outline={0} drop={0}>
          {text}
        </DisplayText>
      </span>
    </div>
  );
}

/** Touch counter: 3 pips, filled = touches used by this phone's team in the current possession. */
export function TouchPips({ used, team }: { used: number; team: Team }) {
  return (
    <div className="touch-pips" data-testid="touch-pips" aria-label={`${used} of 3 touches`}>
      {[0, 1, 2].map((i) => (
        <span key={i} className={`touch-pip${i < used ? ` touch-pip--on touch-pip--${teamKey(team)}` : ''}`} />
      ))}
    </div>
  );
}
