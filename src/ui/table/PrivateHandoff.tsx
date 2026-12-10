import { useLayoutEffect, useRef, type ReactNode } from 'react';

/** A native modal makes the rest of the app inert, not just the obscured table. */
export function PrivateHandoff({ children }: { children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const reveal = element.querySelector<HTMLButtonElement>('button');
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const native = typeof element.showModal === 'function';
    const priorInert: Element[] = [];
    if (native) {
      element.showModal();
    } else {
      // Non-modal environments (including jsdom) still keep siblings out of the tab order.
      element.setAttribute('open', '');
      for (let node: Element | null = element; node && node !== document.body; node = node.parentElement) {
        for (const sibling of Array.from(node.parentElement?.children ?? [])) {
          if (sibling !== node && !sibling.hasAttribute('inert')) {
            sibling.setAttribute('inert', '');
            priorInert.push(sibling);
          }
        }
      }
    }
    reveal?.focus({ preventScroll: true });
    return () => {
      if (native && element.open) element.close();
      else element.removeAttribute('open');
      priorInert.forEach((sibling) => sibling.removeAttribute('inert'));
      if (previous?.isConnected && previous !== document.body) previous.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      className="shield private-handoff"
      ref={dialog}
      aria-modal="true"
      aria-label="Pass the device"
      onCancel={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key !== 'Tab') return;
        event.preventDefault();
        // Reveal is the only handoff action; Tab and Shift-Tab stay with it.
        event.currentTarget.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
      }}
    >
      {children}
    </dialog>
  );
}
