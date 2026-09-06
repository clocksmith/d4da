import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';

function inspect(overrides: Record<string, string | undefined> = {}) {
  return spawnSync(process.execPath, ['scripts/deploy-room-service.mjs', '--check'], {
    encoding: 'utf8',
    env: {
      ...process.env,
      D4DA_TURN_HOST: 'turn.example.test',
      D4DA_TURN_URLS: 'turn:turn.example.test:3478?transport=udp,turn:turn.example.test:3478?transport=tcp',
      D4DA_TURN_SECRET_RESOURCE: 'projects/506730551098/secrets/reploid-turn-shared-secret',
      D4DA_TURN_SECRET_VERSION: '1',
      D4DA_ROOM_SERVICE_ACCOUNT: 'd4da-room-source@binesc.iam.gserviceaccount.com',
      ...overrides,
    },
  });
}

describe('room service deployment contract', () => {
  it('exposes only the intended public service without changing organization policy', () => {
    const result = inspect();
    expect(result.status).toBe(0);
    const command = JSON.parse(result.stdout);
    expect(command.published).toBe(false);
    expect(command.command).toBe('gcloud');
    expect(command.args.slice(0, 3)).toEqual(['run', 'deploy', 'd4da-room-source']);
    expect(command.args).toContain('--no-invoker-iam-check');
    expect(command.args).not.toContain('--allow-unauthenticated');
    expect(command.args[command.args.indexOf('--service-account') + 1]).toBe('d4da-room-source@binesc.iam.gserviceaccount.com');
    expect(command.args[command.args.indexOf('--max-instances') + 1]).toBe('1');
    expect(command.args[command.args.indexOf('--project') + 1]).toBe('binesc');
    expect(command.args).toContain('D4DA_TURN_SHARED_SECRET=projects/506730551098/secrets/reploid-turn-shared-secret:1');
    expect(command.args).toContain('--update-env-vars');
  });

  it('requires a pinned secret version and the configured relay host', () => {
    expect(inspect({ D4DA_TURN_SECRET_VERSION: 'latest' }).status).not.toBe(0);
    expect(inspect({ D4DA_TURN_URLS: 'turn:unapproved.example.test:3478?transport=udp' }).status).not.toBe(0);
  });

  it('normalizes the local project resource and rejects unsupported cross-project ID syntax before building', () => {
    const result = inspect({ D4DA_TURN_SECRET_RESOURCE: 'projects/binesc/secrets/d4da-turn-shared-secret' });
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout).args).toContain('D4DA_TURN_SHARED_SECRET=d4da-turn-shared-secret:1');
    expect(inspect({ D4DA_TURN_SECRET_RESOURCE: 'projects/reploid/secrets/reploid-turn-shared-secret' }).status).not.toBe(0);
  });

  it('rejects default compute identities and identities outside the app project', () => {
    expect(inspect({ D4DA_ROOM_SERVICE_ACCOUNT: '240347047289-compute@developer.gserviceaccount.com' }).status).not.toBe(0);
    expect(inspect({ D4DA_ROOM_SERVICE_ACCOUNT: 'd4da-room-source@reploid.iam.gserviceaccount.com' }).status).not.toBe(0);
  });
});
