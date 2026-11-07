import { Fragment } from 'react';
import type { CourtDiagram } from '../lobby-logic.js';

const teamKey = (t: 0 | 1) => (t === 0 ? 'coral' : 'cyan');

/**
 * Small diagram of the phone row as it will lie on the table (lobby): left to right by slot, in team
 * colours, the net between the teams, YOU on this phone.
 */
export function CourtRow({ diagram }: { diagram: CourtDiagram }) {
  return (
    <div className="court-row" data-testid="court-row">
      {diagram.phones.map((p, i) => (
        <Fragment key={p.id}>
          {diagram.netAfter === i ? <span className="court-row__net" data-testid="court-row-net" /> : null}
          <span className={`court-row__phone court-row__phone--${teamKey(p.team)}${p.you ? ' court-row__phone--you' : ''}`} data-testid={p.you ? 'court-row-you' : 'court-row-phone'}>
            {p.you ? 'YOU' : String(p.slot + 1)}
          </span>
        </Fragment>
      ))}
    </div>
  );
}
