import type { FullConfig, FullResult, Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import { startRun, finishRun } from './run-evidence.mjs';

/** Supplements Playwright's standard reporter without replacing its result interface. */
export default class EvidenceReporter implements Reporter {
  private run: Awaited<ReturnType<typeof startRun>> | undefined;
  private cases: unknown[] = [];
  async onBegin(config: FullConfig) {
    this.run = await startRun(process.cwd(), 'e2e', process.argv, {
      projects: config.projects.map(project => ({ name: project.name, use: project.use })),
      workers: config.workers, retries: config.projects.map(project => project.retries),
    });
  }
  onTestEnd(test: TestCase, result: TestResult) {
    this.cases.push({ title: test.titlePath(), file: test.location.file, line: test.location.line,
      expectedStatus: test.expectedStatus, status: result.status, retry: result.retry,
      startedAt: result.startTime.toISOString(), durationMs: result.duration,
      errors: result.errors, stdout: result.stdout.map(String), stderr: result.stderr.map(String),
      attachments: result.attachments.map(attachment => ({ name: attachment.name,
        path: attachment.path, contentType: attachment.contentType })) });
  }
  async onEnd(result: FullResult) {
    if (this.run) await finishRun(this.run, { status: result.status, cases: this.cases });
  }
}
