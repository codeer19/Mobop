import type { ReactNode } from 'react';

export interface SheetProps {
  /** y of the sheet's top edge in the 390 x 844 frame. */
  top: number;
  onDismiss?: () => void;
  children?: ReactNode;
  /** Drawn on the dim layer, above the menu but behind the sheet (e.g. a peeking Bloop). */
  peek?: ReactNode;
  testId?: string;
}

/** Bottom sheet over a dimmed screen (approved screen 02): cream, 36 px radius, ink outline, handle. */
export function Sheet({ top, onDismiss, children, peek, testId }: SheetProps) {
  return (
    <>
      <div className="sheet-dim" onClick={onDismiss} />
      {peek}
      <div className="sheet" style={{ top }} data-testid={testId}>
        <span className="sheet__handle" />
        {children}
      </div>
    </>
  );
}
