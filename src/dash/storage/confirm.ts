/**
 * A yes/no question in a native modal <dialog>. Unlike window.confirm it does not freeze the page,
 * so a background refresh keeps running underneath it, and a test can read and answer it.
 */
import { el, type Scope } from '../../vendor/vanilla-web-starter/dom/index.mjs';

export interface ConfirmRequest {
  /** The full question. State the exact thing that will be deleted. */
  readonly message: string;
  readonly confirmLabel: string;
  readonly cancelLabel: string;
  /** Names the dialog for tests and assistive technology. */
  readonly name: string;
}

/**
 * Resolves true only when the confirm button is pressed. Cancel, Escape, a backdrop dismissal and
 * disposal of the owning scope all resolve false. Focus starts on Cancel and returns to the
 * element that had it.
 */
export function confirmInDialog(scope: Scope, host: HTMLElement, request: ConfirmRequest): Promise<boolean> {
  return new Promise((resolve) => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const child = scope.child();
    const cancel = el('button', { type: 'button', className: 'd4-btn', dataset: { confirmCancel: '' } }, request.cancelLabel);
    const confirm = el('button', { type: 'button', className: 'd4-btn d4-btn--danger', dataset: { confirmAccept: '' } }, request.confirmLabel);
    const message = el('p', { dataset: { confirmMessage: '' } }, request.message);
    const dialog = el(
      'dialog',
      { className: 'd4-modal d4-modal--sm d4-confirm', dataset: { confirm: request.name }, attrs: { 'aria-label': request.message } },
      message,
      el('div', { className: 'd4-confirm__actions' }, cancel, confirm),
    );
    let accepted = false;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      child.dispose();
      dialog.remove();
      if (opener?.isConnected) opener.focus();
      resolve(accepted);
    };
    child.listen(cancel, 'click', () => dialog.close());
    child.listen(confirm, 'click', () => {
      accepted = true;
      dialog.close();
    });
    child.listen(dialog, 'close', finish);
    // The owning view went away with the question still open: that is a "no".
    child.onCleanup(() => {
      if (settled) return;
      accepted = false;
      if (dialog.open) dialog.close();
      finish();
    });
    host.append(dialog);
    dialog.showModal();
    cancel.focus();
  });
}
