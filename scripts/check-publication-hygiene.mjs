#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import {
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

const PRIVATE_HOME_PATTERNS = Object.freeze([
  {
    label: 'macOS user home',
    pattern: /\/Users\/(?!(?:<user>|runner|Shared)(?=\/|[\s"'`,:}\]]|$))[^/\s"'`]+/g,
    replacement: '/workspace',
  },
  {
    label: 'Linux user home',
    pattern: /\/home\/(?!(?:user|runner|x|web_user|chrome)(?=\/|[\s"'`,:}\]]|$))[^/\s"'`]+/g,
    replacement: '/workspace',
  },
  {
    label: 'Windows user home',
    pattern: /[A-Za-z]:\\Users\\(?!<user>(?:\\|$)|runner(?:\\|$)|Public(?:\\|$))[^\\\s"'`]+/g,
    replacement: 'C:\\workspace',
  },
]);

function listTrackedFiles() {
  return execFileSync('git', ['ls-files', '-z'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  }).split('\0').filter(Boolean);
}

function listFilesRecursively(rootPath) {
  const absoluteRoot = path.resolve(rootPath);
  if (!statSync(absoluteRoot).isDirectory()) return [absoluteRoot];

  const files = [];
  const pending = [absoluteRoot];
  while (pending.length > 0) {
    const current = pending.pop();
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (entry.name === '.git' || entry.name === 'node_modules') continue;
      const entryPath = path.join(current, entry.name);
      if (entry.isDirectory()) pending.push(entryPath);
      else if (entry.isFile()) files.push(entryPath);
    }
  }
  return files;
}

function scanText(filePath, shouldWrite) {
  if (!existsSync(filePath) || !statSync(filePath).isFile()) {
    return { findings: [], replacements: 0 };
  }
  const bytes = readFileSync(filePath);
  if (bytes.includes(0)) return { findings: [], replacements: 0 };

  let content = bytes.toString('utf8');
  const findings = [];
  const lines = content.split('\n');
  for (let index = 0; index < lines.length; index++) {
    for (const { label, pattern } of PRIVATE_HOME_PATTERNS) {
      pattern.lastIndex = 0;
      if (pattern.test(lines[index])) findings.push({ filePath, line: index + 1, label });
    }
  }

  let replacements = 0;
  if (shouldWrite && findings.length > 0) {
    for (const { pattern, replacement } of PRIVATE_HOME_PATTERNS) {
      pattern.lastIndex = 0;
      content = content.replace(pattern, () => {
        replacements++;
        return replacement;
      });
    }
    writeFileSync(filePath, content);
  }

  return { findings, replacements };
}

function main() {
  const shouldWrite = process.argv.includes('--write');
  const requestedPaths = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
  const files = requestedPaths.length > 0
    ? requestedPaths.flatMap(listFilesRecursively)
    : listTrackedFiles();

  const results = files.map((filePath) => scanText(filePath, shouldWrite));
  const findings = results.flatMap((result) => result.findings);
  const replacements = results.reduce((sum, result) => sum + result.replacements, 0);

  if (shouldWrite) {
    console.log(`publication hygiene sanitized ${replacements} private path(s)`);
    return;
  }

  if (findings.length > 0) {
    for (const finding of findings) {
      console.error(`${finding.filePath}:${finding.line}: ${finding.label}`);
    }
    console.error(`publication hygiene failed: ${findings.length} private path(s)`);
    process.exitCode = 1;
    return;
  }

  console.log(`publication hygiene passed: ${files.length} text/binary files inspected`);
}

main();
