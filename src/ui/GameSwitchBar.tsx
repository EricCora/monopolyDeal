import { useEffect, useRef } from 'react';
import type { SavedGameSlotV1 } from '../persistence/storage';
import './gameSwitch.css';

export function GameSwitchBar({ full, failed, onCancel, onDiscard, slot, onUndo, onDismiss }: {
  full: boolean; failed: boolean; slot: SavedGameSlotV1 | null;
  onCancel: () => void; onDiscard: () => void; onUndo: () => void; onDismiss: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (element.showModal) element.showModal();
    else element.open = true;
  }, [full, failed]);
  useEffect(() => {
    if (!slot) return;
    const timer = window.setTimeout(onDismiss, 10000);
    return () => window.clearTimeout(timer);
  }, [slot, onDismiss]);
  return <>
    {(full || failed) && <dialog className="switch-question" ref={dialog} onCancel={onCancel} aria-labelledby="switch-title">
      <h2 id="switch-title">{failed ? 'Couldn’t switch games' : 'All 5 save slots are full'}</h2>
      <p>{failed ? 'Check free storage and try again.' : 'Discard the game in progress? Your five saved games will stay as they are.'}</p>
      <button onClick={onCancel}>{failed ? 'Close' : 'Keep Current Game'}</button>
      {!failed && <button onClick={onDiscard}>Discard Current Game</button>}
    </dialog>}
    {slot && <aside className="switch-bar" role="status">
      Previous game saved
      <button onClick={onUndo} aria-label="Undo game switch">Undo</button>
      <button onClick={onDismiss} aria-label="Dismiss saved game notice">×</button>
    </aside>}
  </>;
}
