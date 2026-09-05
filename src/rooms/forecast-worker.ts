import { BaselineExecutor, type ForecastExecutor } from './forecast';
import type { ForecastRun } from './types';
import { DopplerExecutor } from './doppler-executor';
import { IndexedRoomStore } from './store';

const baseline = new BaselineExecutor();
const doppler = new DopplerExecutor(new IndexedRoomStore());
let queue: Promise<void> = Promise.resolve();
const jobs = new Map<string, AbortController>();
type WorkerRequest = { id: string; kind: 'execute'; run: ForecastRun; values: ArrayBuffer; binding?: { assignmentHash: string } } | { id: string; kind: 'cancel' };
addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  const message = event.data;
  if (message.kind === 'cancel') { jobs.get(message.id)?.abort(new Error('Forecast cancelled')); return; }
  if (jobs.has(message.id) || jobs.size >= 8) { postMessage({ id: message.id, error: 'Forecast worker queue is full' }); return; }
  const controller = new AbortController(); jobs.set(message.id, controller);
  queue = queue.then(async () => {
    try {
      const run = message.run;
      run.snapshot.values = Array.from(new Float64Array(message.values));
      const executor: ForecastExecutor = run.model === 'chronos-bolt-tiny' ? doppler : baseline;
      const result = await executor.execute(run, controller.signal, message.binding);
      postMessage({ id: message.id, result });
    } catch (error) { postMessage({ id: message.id, error: String(error) }); }
    finally { jobs.delete(message.id); }
  });
});
