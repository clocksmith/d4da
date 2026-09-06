import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import path from 'node:path';

const project = 'binesc', region = 'us-central1', zone = 'us-central1-a';
const host = process.env.D4DA_TURN_HOST;
if (!host || !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(host)) {
  throw new Error('D4DA_TURN_HOST must be the public certificate hostname');
}
const secret = 'd4da-turn-shared-secret', version = '1';
const account = 'd4da-turn@binesc.iam.gserviceaccount.com';
function cloud(args, input) {
  const result = spawnSync('gcloud', [...args, '--project', project, '--quiet'], {
    encoding: 'utf8', input, maxBuffer: 4 * 1024 * 1024,
  });
  if (result.status !== 0) throw new Error(result.stderr || 'Cloud command failed');
  return result.stdout;
}
function ensure(describe, create) {
  const result = spawnSync('gcloud', [...describe, '--project', project, '--quiet', '--format=json'], { encoding: 'utf8' });
  if (result.status === 0) return JSON.parse(result.stdout);
  if (!/not found|NOT_FOUND|does not exist/i.test(result.stderr)) throw new Error(result.stderr);
  console.log(JSON.stringify({ creating: create }));
  cloud(create);
  return JSON.parse(cloud([...describe, '--format=json']));
}

cloud(['services', 'enable', 'compute.googleapis.com', 'secretmanager.googleapis.com', 'iap.googleapis.com']);
ensure(['iam', 'service-accounts', 'describe', account],
  ['iam', 'service-accounts', 'create', 'd4da-turn', '--display-name', 'D4DA isolated TURN relay']);
cloud(['projects', 'add-iam-policy-binding', project, '--member', 'serviceAccount:' + account,
  '--role', 'roles/logging.logWriter', '--condition=None']);
ensure(['secrets', 'describe', secret], ['secrets', 'create', secret, '--replication-policy', 'automatic']);
const versions = JSON.parse(cloud(['secrets', 'versions', 'list', secret, '--format=json']));
if (!versions.length) cloud(['secrets', 'versions', 'add', secret, '--data-file=-'], randomBytes(32).toString('hex'));
const pinned = JSON.parse(cloud(['secrets', 'versions', 'describe', version, '--secret', secret, '--format=json']));
if (pinned.state !== 'ENABLED') throw new Error('The pinned relay secret version must be enabled');
for (const identity of [account, 'd4da-room-source@binesc.iam.gserviceaccount.com']) {
  cloud(['secrets', 'add-iam-policy-binding', secret, '--member', 'serviceAccount:' + identity, '--role', 'roles/secretmanager.secretAccessor']);
}
const address = ensure(['compute', 'addresses', 'describe', 'd4da-turn-ip', '--region', region],
  ['compute', 'addresses', 'create', 'd4da-turn-ip', '--region', region, '--network-tier', 'PREMIUM']);
ensure(['compute', 'networks', 'describe', 'd4da-turn'],
  ['compute', 'networks', 'create', 'd4da-turn', '--subnet-mode', 'custom', '--bgp-routing-mode', 'regional']);
ensure(['compute', 'networks', 'subnets', 'describe', 'd4da-turn-us-central1', '--region', region],
  ['compute', 'networks', 'subnets', 'create', 'd4da-turn-us-central1', '--region', region, '--network', 'd4da-turn', '--range', '10.42.0.0/28']);
ensure(['compute', 'firewall-rules', 'describe', 'd4da-turn-public'],
  ['compute', 'firewall-rules', 'create', 'd4da-turn-public', '--network', 'd4da-turn', '--direction', 'INGRESS', '--action', 'ALLOW',
    '--rules', 'tcp:80,tcp:443,tcp:3478,udp:3478,udp:49160-49359', '--source-ranges', '0.0.0.0/0', '--target-tags', 'd4da-turn']);
ensure(['compute', 'firewall-rules', 'describe', 'd4da-turn-iap-ssh'],
  ['compute', 'firewall-rules', 'create', 'd4da-turn-iap-ssh', '--network', 'd4da-turn', '--direction', 'INGRESS', '--action', 'ALLOW',
    '--rules', 'tcp:22', '--source-ranges', '35.235.240.0/20', '--target-tags', 'd4da-turn']);
const instance = ensure(['compute', 'instances', 'describe', 'd4da-turn', '--zone', zone],
  ['compute', 'instances', 'create', 'd4da-turn', '--zone', zone, '--machine-type', 'e2-micro',
    '--network-interface', 'subnet=d4da-turn-us-central1,address=' + address.address + ',network-tier=PREMIUM',
    '--service-account', account, '--scopes', 'cloud-platform', '--tags', 'd4da-turn',
    '--image-family', 'debian-12', '--image-project', 'debian-cloud', '--boot-disk-size', '10GB',
    '--metadata', 'd4da-turn-host=' + host + ',d4da-turn-secret-version=' + version,
    '--metadata-from-file', 'startup-script=' + path.resolve('scripts/room-turn-startup.sh') +
      ',d4da-turn-launcher=' + path.resolve('scripts/run-room-turn.mjs') + ',d4da-turn-installer=' + path.resolve('scripts/install-room-turn.sh')]);
console.log(JSON.stringify({ project, region, zone, instance: instance.name, address: address.address, host,
  secretResource: 'projects/binesc/secrets/' + secret, secretVersion: version,
  status: 'Provisioned infrastructure; DNS, certificate, actual listeners and browser allocation require verification' }));
