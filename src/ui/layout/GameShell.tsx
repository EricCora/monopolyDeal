import { useMemo, type ReactNode } from 'react';
import { ChristmasScene } from '../christmas/ChristmasScene';
import { ChristmasTheme } from '../christmas/theme';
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
  const holiday = useMemo(() => !highContrast && (tableStyle === 'christmas' || tableStyle === 'christmas_pink')
    ? { pink: tableStyle === 'christmas_pink', still: reducedMotion } : null,
  [highContrast, tableStyle, reducedMotion]);
  return (
    <main
      data-still={reducedMotion || undefined}
      className={`game-shell text-scale-${textScale} table-style-${tableStyle.replace('_', '-')} card-back-${cardBack.replace('_', '-')} ${highContrast ? 'is-high-contrast' : ''} ${screenClassName ?? ''}`}
    >
      <ChristmasTheme.Provider value={holiday}>
        <ChristmasScene surface="room" />
        <div className="game-shell-inner">{children}</div>
      </ChristmasTheme.Provider>
      <footer className="game-shell-footer">
        <small>Monopoly Deal local pass-and-play.</small>
      </footer>
    </main>
  );
}
