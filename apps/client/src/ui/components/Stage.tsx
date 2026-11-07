import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { stageLayout, type StageLayout } from '../stage-layout.js';

/** Reads env(safe-area-inset-*) in px via a probe element. */
function readSafeArea(): { top: number; bottom: number } {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)';
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const out = { top: Number.parseFloat(cs.paddingTop) || 0, bottom: Number.parseFloat(cs.paddingBottom) || 0 };
  probe.remove();
  return out;
}

export function useStageLayout(): StageLayout {
  const compute = () => {
    const safe = readSafeArea();
    return stageLayout(window.innerWidth, window.innerHeight, safe.top, safe.bottom);
  };
  const [layout, setLayout] = useState<StageLayout>(compute);
  useEffect(() => {
    const on = () => setLayout(compute());
    window.addEventListener('resize', on);
    window.addEventListener('orientationchange', on);
    return () => {
      window.removeEventListener('resize', on);
      window.removeEventListener('orientationchange', on);
    };
  }, []);
  return layout;
}

export interface StageProps {
  /** Full-bleed background image (cover, anchored at the bottom). */
  background?: string;
  /** Background colour token var behind the image (e.g. 'var(--grape-500)'). */
  backdrop?: string;
  /** Extra full-bleed layer between the background and the frame. */
  underlay?: ReactNode;
  children?: ReactNode;
  /** Layers drawn above the frame in viewport space (sheets, toasts). */
  overlay?: ReactNode;
  testId?: string;
}

/**
 * A screen: full-bleed background plus a 390 x 844 design frame scaled uniformly and centred, so
 * every screen matches its approved design pixel for pixel at 390 x 844.
 */
export function Stage({ background, backdrop, underlay, children, overlay, testId }: StageProps) {
  const { scale, extraTop, extraBottom } = useStageLayout();
  const frameStyle = {
    '--stage-scale': String(scale),
    top: `calc(50% + ${(extraTop - extraBottom) / 2}px)`,
  } as CSSProperties;
  return (
    <div className="stage" style={backdrop ? { background: backdrop } : undefined} data-testid={testId}>
      {background ? <div className="stage__bg" style={{ backgroundImage: `url("${background}")` }} /> : null}
      {underlay}
      <div className="stage__frame" style={frameStyle}>
        {children}
      </div>
      {overlay}
    </div>
  );
}
