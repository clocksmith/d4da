import type { FullConfig, FullResult, Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import { startRun, finishRun } from './run-evidence.mjs';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';

/** Supplements Playwright's standard reporter without replacing its result interface. */
export default class EvidenceReporter implements Reporter {
  private run: ReturnType<typeof startRun>;
  private cases: unknown[] = [];
  private attachments: Promise<unknown>[] = [];
  private errors: unknown[] = [];
  private configuration: unknown;
  constructor() { this.run = startRun(process.cwd(), 'e2e', process.argv); }
  onBegin(config: FullConfig) {
    this.configuration = {
      projects: config.projects.map(project => ({ name: project.name, use: project.use })),
      workers: config.workers, retries: config.projects.map(project => project.retries),
    };
  }
  onError(error: unknown) { this.errors.push(error); }
  onTestEnd(test: TestCase, result: TestResult) {
    this.attachments.push(Promise.all(result.attachments.map(async attachment => {
      try {
        const bytes = attachment.body ?? (attachment.path ? await fs.readFile(attachment.path) : null);
        return { test: test.id, retry: result.retry, name: attachment.name, path: attachment.path,
          contentType: attachment.contentType, sizeBytes: bytes?.length ?? null,
          hash: bytes ? 'sha256:' + createHash('sha256').update(bytes).digest('hex') : null };
      } catch (error) { return { test: test.id, name: attachment.name, path: attachment.path, error: String(error) }; }
    })));
    this.cases.push({ title: test.titlePath(), file: test.location.file, line: test.location.line,
      expectedStatus: test.expectedStatus, status: result.status, retry: result.retry,
      startedAt: result.startTime.toISOString(), durationMs: result.duration,
      errors: result.errors, stdout: result.stdout.map(String), stderr: result.stderr.map(String),
      attachments: result.attachments.map(attachment => ({ name: attachment.name,
        path: attachment.path, contentType: attachment.contentType })) });
  }
  async onEnd(result: FullResult) {
    await finishRun(await this.run, { status: result.status, configuration: this.configuration,
      errors: this.errors, cases: this.cases, attachments: (await Promise.all(this.attachments)).flat() });
  }
}
