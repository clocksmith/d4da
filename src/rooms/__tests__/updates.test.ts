import { describe, expect, it } from 'vitest';
import { createSigningIdentity } from '../../lib/signed-record';
import { RoomService } from '../room';
import { MemoryRoomStore } from '../store';
import { csvDescriptor, parseSeriesCsv } from '../csv';
import { BaselineExecutor, type ForecastExecutor } from '../forecast';
import { RoomUpdates } from '../updates';

async function until(predicate: () => boolean | Promise<boolean>) {
  for (let i = 0; i < 400; i++) { if (await predicate()) return; await new Promise(resolve => setTimeout(resolve, 5)); }
  throw new Error('Update condition did not complete');
}

describe('release-driven forecast subscription', () => {
  it('coalesces computation, retains every correction, and pins a running comparison', async () => {
    const service = new RoomService(new MemoryRoomStore(), await createSigningIdentity());
    const descriptor = csvDescriptor('demand.csv', 'count', 86400000, true, 'urn:owned:share');
    const room = await service.create({ title: 'Demand', question: 'What comes next?', target: { streamId: descriptor.id,
      unit: 'count', horizon: 1, stepMs: 86400000, season: 7, outcomeRule: 'first-published' } });
    const rows = parseSeriesCsv('date,value\n' + Array.from({ length: 14 }, (_, i) => `2026-08-${String(i + 1).padStart(2, '0')},${i + 1}`).join('\n'));
    await service.publish(room.room.payload.id, descriptor, rows);
    let unblock: () => void = () => {};
    const blocked = new Promise<void>(resolve => { unblock = resolve; }); let calls = 0;
    const baseline = new BaselineExecutor();
    const executor: ForecastExecutor = { modelHash: model => baseline.modelHash(model), execute: async (run, signal) => {
      calls++; if (calls === 1) await blocked; return baseline.execute(run, signal);
    } };
    const updates = new RoomUpdates(service, room.room.payload.id, executor, ['last-value', 'seasonal-naive'], { coalesceMs: 10, maxBatches: 2 });
    try {
      await updates.start();
      await until(() => calls === 1);
      for (let value = 20; value < 23; value++) await service.publish(room.room.payload.id, descriptor, [{ ...rows[0], value: String(value) }]);
      unblock();
      await until(() => updates.status.completedBatches === 2);
      const state = await service.get(room.room.payload.id);
      expect(state.versions).toHaveLength(4); expect(state.runs).toHaveLength(4); expect(state.results).toHaveLength(4);
      expect(state.runs[0].payload.snapshotHash).toBe(state.runs[1].payload.snapshotHash);
      expect(state.runs[2].payload.snapshotHash).toBe(state.runs[3].payload.snapshotHash);
      expect(state.runs[0].payload.snapshot.values[0]).toBe(1);
      expect(state.runs[2].payload.snapshot.values[0]).toBe(22);
      expect(state.runs.every(r => r.payload.updatePolicy === 'release')).toBe(true);
      await service.publish(room.room.payload.id, descriptor, [{ ...rows[0], value: '23' }]);
      await until(() => updates.status.phase === 'limit');
      expect((await service.get(room.room.payload.id)).results).toHaveLength(4);
    } finally { unblock(); updates.stop(); }
  });
});
