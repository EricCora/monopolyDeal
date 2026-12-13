import { useEffect, useRef, useState } from 'react';
import { practiceLabel, type PracticeDecision } from '../../replay/practice';
import { Icon } from '../components/icons';

interface PracticePickerProps {
  choices: PracticeDecision[];
  initial: PracticeDecision;
  originalWin: boolean;
  onStart: (decision: PracticeDecision) => void;
  onClose: () => void;
}

export function PracticePicker({ choices, initial, originalWin, onStart, onClose }: PracticePickerProps) {
  const [selected, setSelected] = useState(initial);
  const dialog = useRef<HTMLDialogElement>(null);
  const active = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (el?.showModal) el.showModal();
    else el?.setAttribute('open', '');
    active.current?.scrollIntoView?.({ block: 'center' });
    active.current?.focus({ preventScroll: true });
    return () => el?.close?.();
  }, []);
  return (
    <dialog ref={dialog} className="practice-picker" aria-label="Play It Again" onCancel={onClose}>
      <header>
        <h2>Play It Again</h2>
        <button className="icon-button" type="button" onClick={onClose} aria-label="Back to replay"><Icon name="close" /></button>
      </header>
      <div className="practice-layout">
        <div className="practice-timeline" role="group" aria-label="Your decisions">
          {choices.map((choice) => (
            <button
              type="button"
              ref={choice.index === selected.index ? active : undefined}
              key={choice.index}
              aria-label={practiceLabel(choice)}
              aria-pressed={choice.index === selected.index}
              onClick={() => setSelected(choice)}
            >
              <span>T{choice.turn}</span>
              <strong>{choice.title}</strong>
              {choice.index === selected.index ? <Icon name="chevron" /> : null}
            </button>
          ))}
        </div>
        <section className="practice-preview">
          <div aria-live="polite">
            <small>Turn {selected.turn} / Move {selected.index + 1}</small>
            <h3>{selected.title}</h3>
            <p>{selected.detail}</p>
            <p>Practice only. Your original {originalWin ? 'win' : 'loss'} and stats stay the same.</p>
          </div>
          <button type="button" className="primary-button" onClick={() => onStart(selected)}>Try another move</button>
        </section>
      </div>
    </dialog>
  );
}
