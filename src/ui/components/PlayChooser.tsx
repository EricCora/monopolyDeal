import { useEffect, useRef } from 'react';
import type { GameVariant } from '../../cards/catalog';
import { ActionLabelText } from './ActionLabelText';
import { CardView } from './CardView';
import { Icon } from './icons';

export interface ActionVariantView {
  id: string;
  label: string;
  description?: string;
  /** Card effect vs. banking; never changes the displayed order or number keys. */
  effect?: string;
  charge?: string;
  requiresConfirmation?: boolean;
  riskLevel?: 'low' | 'medium' | 'high';
  previewText?: string;
  /** Leave off the "Big play" badge, as on a rent color that earns less than another. */
  hideRiskBadge?: boolean;
}

interface PlayChooserProps {
  cardId: string;
  cardLabel?: string;
  options: ActionVariantView[];
  title?: string;
  docked?: boolean;
  /** Why the card can't do what it's meant for, when only something lesser is on offer. */
  note?: string | null;
  confirmRisky?: boolean;
  gameVariant?: GameVariant;
  onChoose: (id: string) => void;
  onClose: () => void;
}

export function PlayChooser({ cardId, cardLabel, options, title, note, docked = false, confirmRisky = false, gameVariant = 'classic', onChoose, onClose }: PlayChooserProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const priorFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const onChooseRef = useRef(onChoose);
  const optionsRef = useRef(options);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    onChooseRef.current = onChoose;
  }, [onChoose]);

  useEffect(() => {
    optionsRef.current = options;
  }, [options]);

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    priorFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusables = root.querySelectorAll<HTMLButtonElement>('button');
    focusables[0]?.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }

      if (!event.metaKey && !event.ctrlKey && !event.altKey && event.key >= '1' && event.key <= '9') {
        const chosen = optionsRef.current[Number(event.key) - 1];
        if (chosen) {
          event.preventDefault();
          onChooseRef.current(chosen.id);
          return;
        }
      }

      if (event.key !== 'Tab') return;
      const items = Array.from(root.querySelectorAll<HTMLButtonElement>('button'));
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;

      if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      priorFocusRef.current?.focus({ preventScroll: true });
    };
  }, []);

  return (
    <div
      className={`sheet-overlay play-chooser-overlay${docked ? ' club-chooser' : ''}`}
      role="presentation"
      onClick={(event) => {
        event.stopPropagation();
        onClose();
      }}
    >
      <div
        className="sheet play-chooser"
        role="dialog"
        aria-modal="true"
        aria-label={`Choose how to play ${cardLabel ?? cardId}`}
        ref={containerRef}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="play-chooser-head">
          <CardView cardId={cardId} width={124} gameVariant={gameVariant} decorative />
          <h3>{title ?? cardLabel ?? cardId}</h3>
          {docked && <button type="button" aria-label="Cancel" onClick={onClose}><Icon name="close" /></button>}
        </header>
        {note ? (
          <p className="play-chooser-note"><Icon name="info" /> {note}</p>
        ) : null}
        <div className="play-options">
          {options.map((option, index) => {
            // No winner badge for equal rent; the two choices collect the same amount.
            const tiedRent = docked && option.charge && options.some(other =>
              other.id !== option.id && other.charge === option.charge);
            const showRisk = confirmRisky && option.requiresConfirmation && !option.hideRiskBadge && !tiedRent;
            const detail = option.description || (showRisk && option.previewText) || option.effect;
            const riskTone = option.riskLevel === 'high' ? 'is-high' : 'is-medium';
            return (
              <button key={option.id} type="button" className={`play-option ${option.effect ? 'is-effect' : ''} ${showRisk ? `has-risk ${riskTone}` : ''}`} onClick={() => onChoose(option.id)}>
                <span className="play-option-label-row">
                  <span className={index < 9 ? 'play-option-index' : 'play-option-index sr-only'}>{index + 1}.</span>
                  <ActionLabelText text={option.label} />
                  {showRisk ? (
                    <span className={`play-option-risk ${riskTone}`}>
                      {option.riskLevel === 'high' ? 'High impact' : 'Big play'}
                    </span>
                  ) : null}
                </span>
                {docked && option.charge ? <small>{option.charge}</small> : detail ? <small>{detail}</small> : null}
              </button>
            );
          })}
        </div>
        {!docked && <button type="button" className="play-cancel" onClick={onClose}>
          Cancel
        </button>}
      </div>
    </div>
  );
}
