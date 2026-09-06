import { spawnSync } from 'node:child_process';

const host = process.env.D4DA_TURN_HOST, urls = process.env.D4DA_TURN_URLS;
// gcloud accepts a local secret name or a cross-project resource using the
// numeric project number, not a project ID in the qualified secret argument.
const secret = process.env.D4DA_TURN_SECRET_RESOURCE?.replace(/^projects\/binesc\/secrets\//, '');
const version = process.env.D4DA_TURN_SECRET_VERSION;
const serviceAccount = process.env.D4DA_ROOM_SERVICE_ACCOUNT ?? 'd4da-room-source@binesc.iam.gserviceaccount.com';
if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]@binesc\.iam\.gserviceaccount\.com$/.test(serviceAccount)) {
  throw new Error('D4DA_ROOM_SERVICE_ACCOUNT must name a dedicated service identity in binesc');
}
if (!host || !/^[a-zA-Z0-9.-]+$/.test(host) || !urls || !secret || !version || !/^[1-9][0-9]*$/.test(version) ||
    !/^(?:projects\/[0-9]+\/secrets\/)?[a-zA-Z0-9_-]+$/.test(secret)) {
  throw new Error('Deployment requires D4DA_TURN_HOST, D4DA_TURN_URLS, D4DA_TURN_SECRET_RESOURCE and a numeric D4DA_TURN_SECRET_VERSION. Use a local secret name or projects/PROJECT_NUMBER/secrets/NAME for another project. Use an operating relay and an existing Secret Manager version; never put the shared secret in deployment arguments.');
}
const entries = urls.split(',');
if (!entries.length || entries.length > 8 || entries.some(url => {
  const match = new RegExp('^(turns?):' + host.replaceAll('.', '\\.') + ':(\\d{1,5})\\?transport=(udp|tcp)$').exec(url);
  return !match || Number(match[2]) < 1 || Number(match[2]) > 65535 || (match[1] === 'turns' && match[3] !== 'tcp');
})) {
  throw new Error('Every advertised TURN URL must name the configured relay host and explicit transport');
}
const args = ['run', 'deploy', 'd4da-room-source', '--source', 'artifacts/forecast-rooms/room-service-package',
  '--region', 'us-central1', '--project', 'binesc', '--no-invoker-iam-check', '--max', '1', '--min', '1', '--max-instances', '1', '--min-instances', '0',
  '--service-account', serviceAccount,
  '--concurrency', '20', '--timeout', '20s', '--memory', '256Mi', '--cpu', '1',
  '--update-env-vars', '^@^D4DA_TURN_HOST=' + host + '@D4DA_TURN_URLS=' + urls,
  '--update-secrets', 'D4DA_TURN_SHARED_SECRET=' + secret + ':' + version];
if (process.argv.includes('--check')) console.log(JSON.stringify({ command: 'gcloud', args, published: false }, null, 2));
else {
  const build = spawnSync(process.execPath, ['scripts/build-room-service.mjs'], { stdio: 'inherit' });
  if (build.status !== 0) throw new Error('Room service packaging failed');
  const deploy = spawnSync('gcloud', args, { stdio: 'inherit' });
  process.exitCode = deploy.status ?? 1;
}
