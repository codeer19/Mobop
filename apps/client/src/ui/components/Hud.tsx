import type { CSSProperties } from 'react';
import type { Team } from '@mobop/sim';
import { goalText } from '../hud-logic.js';
import { DisplayText } from './Text.js';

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

/** Width of the "FIRST TO N" pill in the v2 gameplay mock (1x). */
export const GOAL_PILL_WIDTH = 118;

/** "FIRST TO N" pill between the score pills (v2 gameplay mock): cream face, cream-300 lip, ink display text. */
export function GoalPill({ pointsToWin, width = GOAL_PILL_WIDTH, height = 34 }: { pointsToWin: number; width?: number; height?: number }) {
  const style = { '--tw': `${width}px`, '--th': `${height}px` } as CSSProperties;
  return (
    <div className="goal-pill" style={style} data-testid="goal-pill">
      <span className="goal-pill__lip" />
      <span className="goal-pill__face">
        <DisplayText size={15} fill="ink" outline={0} drop={0} style={{ letterSpacing: '1.5px' }}>
          {goalText(pointsToWin)}
        </DisplayText>
      </span>
    </div>
  );
}


