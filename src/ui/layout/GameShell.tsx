import type { ReactNode } from 'react';
import { DEFAULT_TABLE_STYLE, type TableStylePreset } from '../experience';

interface GameShellProps {
  children: ReactNode;
  screenClassName?: string;
  textScale?: 'normal' | 'large';
  highContrast?: boolean;
  reducedMotion?: boolean;
  tableStyle?: TableStylePreset;
  cardBack?: string;
}

export function GameShell({
  children,
  screenClassName,
  textScale = 'normal',
  highContrast = false,
  reducedMotion = false,
  tableStyle = DEFAULT_TABLE_STYLE,
  cardBack = 'classic_red',
}: GameShellProps) {
  return (
    <main
      data-still={reducedMotion || undefined}
      className={`game-shell text-scale-${textScale} table-style-${tableStyle.replace('_', '-')} card-back-${cardBack.replace('_', '-')} ${highContrast ? 'is-high-contrast' : ''} ${screenClassName ?? ''}`}
    >
      {(tableStyle === 'christmas' || tableStyle === 'christmas_pink') && !highContrast && (
        <div className="christmas-sky" aria-hidden="true">
          <div className="christmas-snow" />
          <div className="christmas-lights" />
        </div>
      )}
      <div className="game-shell-inner">{children}</div>
      <footer className="game-shell-footer">
        <small>Monopoly Deal local pass-and-play.</small>
      </footer>
    </main>
  );
}
