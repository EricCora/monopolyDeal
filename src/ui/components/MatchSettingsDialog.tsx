import { useLayoutEffect, useRef, type ReactNode } from 'react';
import './matchSettingsDialog.css';

export function MatchSettingsDialog({ children, onClose, returnFocus }: {
  children: ReactNode;
  onClose: () => void;
  returnFocus: HTMLButtonElement | null;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    dialog.querySelector<HTMLButtonElement>('button')?.focus();
    return () => {
      if (typeof dialog.close === 'function' && dialog.open) dialog.close();
      if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    };
  }, [returnFocus]);

  return (
    <dialog
      aria-label="Match Settings"
      aria-modal="true"
      className="match-settings-dialog"
      ref={dialogRef}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        // Prevent the game/log hotkeys from receiving a key meant for Settings.
        event.stopPropagation();
      }}
    >
      {children}
    </dialog>
  );
}
