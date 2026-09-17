import { useEffect, useRef } from 'preact/hooks';
import type { ComponentChildren } from 'preact';

/** Native modal focus/inertness, with mounted children for ongoing room tasks. */
export function RoomDialog({ open, title, close, children, className = '' }: {
  open: boolean; title: string; close: () => void; children: ComponentChildren; className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || !open) return;
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      dialog.close();
      document.body.style.overflow = overflow;
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [open]);
  return <dialog ref={ref} className={'room-dialog ' + className} aria-label={title}
    onCancel={event => { event.preventDefault(); close(); }}>
    <header className="room-dialog-header"><h2>{title}</h2>
      <button type="button" className="room-quiet" onClick={close} aria-label={'Close ' + title}>Close</button></header>
    <div className="room-dialog-body">{children}</div>
  </dialog>;
}
