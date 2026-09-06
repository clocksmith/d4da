import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const hash = bytes => 'sha256:' + createHash('sha256').update(bytes).digest('hex');
const encode = value => Buffer.from(JSON.stringify(value));
const visible = relative => !relative.split(path.sep).some(part => part.startsWith('.') || part === 'node_modules');
function filesAt(root, prefix = '', allowedRoot, ancestors = new Set()) {
  const real = fs.realpathSync(root);
  const stat = fs.statSync(root);
  if (fs.lstatSync(root).isSymbolicLink() && (!allowedRoot || (real !== allowedRoot && !real.startsWith(allowedRoot + path.sep)))) {
    throw new Error('Hosted link leaves its declared source repository: ' + prefix);
  }
  if (ancestors.has(real)) throw new Error('Hosted source link cycle: ' + prefix);
  if (stat.isFile()) { const bytes = fs.readFileSync(root); return [{ path: prefix, sizeBytes: bytes.length, hash: hash(bytes) }]; }
  const next = new Set([...ancestors, real]);
  return fs.readdirSync(root).sort().filter(visible).flatMap(name => filesAt(path.join(root, name), prefix ? prefix + '/' + name : name, allowedRoot, next));
}

/** Transactional, pinned copies. Current hosted bytes stay intact if any source or rewrite fails. */
export function hostedSync(root, name, sourceRoots, args = process.argv.slice(2)) {
  const target = path.join(root, 'sites/d4da-com', name);
  const attempt = path.join(root, 'artifacts/hosting', new Date().toISOString().replaceAll(':', '-') + '-' + name + '-' + randomUUID().slice(0, 8));
  const staging = path.join(attempt, 'candidate');
  fs.mkdirSync(staging, { recursive: true });
  fs.writeFileSync(path.join(attempt, 'started.json'), JSON.stringify({ name, startedAt: new Date().toISOString(), command: process.argv }) + '\n', { flag: 'wx' });
  const fail = error => {
    if (!fs.existsSync(path.join(attempt, 'failed.json'))) fs.writeFileSync(path.join(attempt, 'failed.json'), JSON.stringify({
      status: 'failed', completedAt: new Date().toISOString(), error: String(error?.stack ?? error) }) + '\n', { flag: 'wx' });
  };
  const from = args.indexOf('--from');
  const retainedDirectory = from < 0 ? null : path.resolve(args[from + 1] ?? '');
  let retained;
  try {
    if (retainedDirectory) {
      retained = JSON.parse(fs.readFileSync(path.join(retainedDirectory, 'candidate.json'), 'utf8'));
      if (retained.schema !== 'd4da.hosted-copy/v1' || retained.name !== name || hash(encode(retained.inputs)) !== retained.inputHash) throw new Error('Invalid retained hosted input record');
      sourceRoots = Object.fromEntries(Object.keys(sourceRoots).map(repo => [repo, path.join(retainedDirectory, 'inputs', repo)]));
      for (const file of retained.inputs) if (!sourceRoots[file.repo] || path.isAbsolute(file.path) || file.path.split('/').includes('..') ||
        hash(fs.readFileSync(path.join(sourceRoots[file.repo], file.path))) !== file.hash) throw new Error('Retained source is missing or corrupt');
    }
  } catch (error) { fail(error); throw error; }
  const pinPath = path.join(root, 'scripts/hosting-pins', name + '.json');
  const sources = new Map();
  const revisions = retained?.revisions ?? Object.entries(sourceRoots).map(([repo, directory]) => ({ repo,
    revision: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: directory, encoding: 'utf8' }).trim() }));
  const recipe = ['scripts/hosted-sync.mjs', 'scripts/sync-world-' + name + '.mjs', 'scripts/check-publication-hygiene.mjs']
    .map(file => ({ path: file, hash: hash(fs.readFileSync(path.join(root, file))) }));
  const recordSource = source => {
    const owner = Object.entries(sourceRoots).find(([, directory]) => source === directory || source.startsWith(directory + path.sep));
    if (!owner) throw new Error('Copy source is outside declared source roots');
    const [repo, directory] = owner;
    for (const file of filesAt(source, path.relative(directory, source), fs.realpathSync(directory))) {
      const key = repo + '/' + file.path;
      const previous = sources.get(key);
      if (previous && previous.hash !== file.hash) throw new Error('Source changed during copy: ' + key);
      sources.set(key, { repo, ...file });
      const saved = path.join(attempt, 'inputs', repo, file.path);
      fs.mkdirSync(path.dirname(saved), { recursive: true });
      fs.copyFileSync(path.join(directory, file.path), saved);
    }
  };
  const copy = (source, destination) => {
    recordSource(source);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.cpSync(source, destination, { recursive: true, dereference: true, filter: file => visible(path.relative(source, file)) });
  };
  const finish = () => {
    const inputs = [...sources.values()].sort((a, b) => (a.repo + '/' + a.path).localeCompare(b.repo + '/' + b.path));
    for (const file of inputs) if (hash(fs.readFileSync(path.join(sourceRoots[file.repo], file.path))) !== file.hash) {
      throw new Error('Source changed before acceptance: ' + file.repo + '/' + file.path);
    }
    for (const file of inputs) if (hash(fs.readFileSync(path.join(attempt, 'inputs', file.repo, file.path))) !== file.hash) throw new Error('Retained copy changed during custody');
    for (const file of recipe) {
      const target = path.join(attempt, 'recipe', file.path);
      fs.mkdirSync(path.dirname(target), { recursive: true }); fs.copyFileSync(path.join(root, file.path), target);
    }
    // Publication transforms are part of the pinned recipe and run before output hashing.
    execFileSync(process.execPath, ['scripts/check-publication-hygiene.mjs', '--write', staging], { cwd: root, stdio: 'pipe' });
    const outputs = filesAt(staging);
    const pin = { schema: 'd4da.hosted-copy/v1', name, revisions, recipe, inputs, outputs,
      inputHash: hash(encode(inputs)), outputHash: hash(encode(outputs)) };
    fs.writeFileSync(path.join(attempt, 'candidate.json'), JSON.stringify(pin, null, 2) + '\n', { flag: 'wx' });
    const previous = fs.existsSync(pinPath) ? JSON.parse(fs.readFileSync(pinPath, 'utf8')) : null;
    if (!args.includes('--update-pin') && (!previous || hash(encode(previous)) !== hash(encode(pin)))) {
      throw new Error('Hosted input/recipe/output differs from its pin. Candidate retained at ' + path.relative(root, attempt) + '. Review it, then use --update-pin to retain a new source identity.');
    }
    if (args.includes('--check')) {
      if (hash(encode(filesAt(target))) !== pin.outputHash) throw new Error('Hosted files differ from the reproducible candidate: ' + name);
    } else {
      if (fs.existsSync(target)) fs.renameSync(target, path.join(attempt, 'previous-hosted'));
      try { fs.renameSync(staging, target); }
      catch (error) { if (fs.existsSync(path.join(attempt, 'previous-hosted'))) fs.renameSync(path.join(attempt, 'previous-hosted'), target); throw error; }
    }
    if (args.includes('--update-pin')) {
      fs.mkdirSync(path.dirname(pinPath), { recursive: true });
      fs.writeFileSync(pinPath + '.tmp', JSON.stringify(pin, null, 2) + '\n');
      fs.renameSync(pinPath + '.tmp', pinPath);
    }
    fs.writeFileSync(path.join(attempt, 'accepted.json'), JSON.stringify({ status: 'passed', checkOnly: args.includes('--check'), inputHash: pin.inputHash, outputHash: pin.outputHash }) + '\n', { flag: 'wx' });
    console.log(JSON.stringify({ name, files: outputs.length, inputHash: pin.inputHash, outputHash: pin.outputHash, evidence: path.relative(root, attempt) }));
  };
  return { staging, sourceRoots, copy, finish, fail };
}
