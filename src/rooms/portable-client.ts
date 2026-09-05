import type { PortableReply, PortableRequest } from './portable-worker';

/** Bulk parsing, encoding, validation and custody stay off the rendering thread. */
export function portableRoomAction(request: PortableRequest, signal?: AbortSignal): Promise<Exclude<PortableReply, { ok: false }>> {
  if (signal?.aborted) return Promise.reject(new Error('Room operation cancelled'));
  const worker = new Worker(new URL('./portable-worker.ts', import.meta.url), { type: 'module' });
  return new Promise((resolve, reject) => {
    const finish = () => { worker.terminate(); signal?.removeEventListener('abort', cancel); };
    const cancel = () => { finish(); reject(new Error('Room operation cancelled; any completed atomic commit is retained')); };
    signal?.addEventListener('abort', cancel, { once: true });
    worker.onerror = event => { finish(); reject(new Error(event.message)); };
    worker.onmessage = (event: MessageEvent<PortableReply>) => {
      finish();
      if (event.data.ok) resolve(event.data);
      else reject(new Error(event.data.error));
    };
    worker.postMessage(request);
  });
}
