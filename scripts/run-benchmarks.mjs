/**
 * Benchmark CI Runner
 *
 * Runs D4DA benchmarks in a headless browser and compares results against baselines.
 * Exits with code 0 if all baselines pass, code 1 if any baseline fails.
 *
 * Usage:
 *   npm run bench:ci           # Runs benchmarks against preview server
 *   node scripts/run-benchmarks.mjs --url http://localhost:5173/bench/
 *
 * Requires:
 *   - Playwright (npm install --save-dev playwright)
 *   - Vite preview server running (or specify custom URL)
 */

import { chromium } from 'playwright';
import { spawn } from 'child_process';
import { startRun, finishRun } from './run-evidence.mjs';
import { sha256 } from './room-evidence.mjs';

// Configuration
const DEFAULT_PORT = 4173; // Vite preview port
const BENCHMARK_PATH = '/bench/';
const BENCHMARK_TIMEOUT = 120000; // 2 minutes max for all benchmarks
const SERVER_STARTUP_TIMEOUT = 30000; // 30 seconds for server to start

/**
 * Parse command line arguments
 */
function parseArgs() {
  const args = process.argv.slice(2);
  const config = {
    url: null,
    startServer: true,
    verbose: false,
    jsonOutput: false,
    channel: undefined,
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--url' && args[i + 1]) {
      config.url = args[++i];
      config.startServer = false;
    } else if (arg === '--no-server') {
      config.startServer = false;
    } else if (arg === '--verbose' || arg === '-v') {
      config.verbose = true;
    } else if (arg === '--json') {
      config.jsonOutput = true;
    } else if (arg === '--channel' && args[i + 1]) {
      config.channel = args[++i];
    } else if (arg === '--help' || arg === '-h') {
      console.log(`
D4DA Benchmark CI Runner

Usage:
  node scripts/run-benchmarks.mjs [options]

Options:
  --url <url>     Use custom URL instead of starting preview server
  --no-server     Don't start preview server (assumes server is already running)
  --verbose, -v   Show all console output from the benchmark page
  --json          Output results as JSON only (for CI parsing)
  --channel <id>  Explicit installed Chromium channel (default: pinned Playwright Chromium)
  --help, -h      Show this help message

Examples:
  npm run bench:ci                    # Build and run against preview server
  node scripts/run-benchmarks.mjs --url http://localhost:5173/bench/
`);
      process.exit(0);
    }
  }

  if (!config.url) {
    config.url = `http://127.0.0.1:${DEFAULT_PORT}${BENCHMARK_PATH}`;
  }

  return config;
}

/**
 * Start the Vite preview server
 */
async function startPreviewServer(verbose) {
  return new Promise((resolve, reject) => {
    if (verbose) {
      console.log('Starting Vite preview server...');
    }

    const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(DEFAULT_PORT), '--strictPort'], {
      stdio: verbose ? 'inherit' : 'pipe',
      shell: false,
    });

    let serverReady = false;
    const timeout = setTimeout(() => {
      if (!serverReady) {
        server.kill();
        reject(new Error('Server startup timeout'));
      }
    }, SERVER_STARTUP_TIMEOUT);

    // Check if server is ready by polling
    const checkServer = async () => {
      try {
        const response = await fetch(`http://127.0.0.1:${DEFAULT_PORT}/`);
        if (response.ok) {
          serverReady = true;
          clearTimeout(timeout);
          resolve(server);
          return;
        }
      } catch {
        // Server not ready yet
      }
      if (!serverReady) {
        setTimeout(checkServer, 500);
      }
    };

    // Start checking after a brief delay
    setTimeout(checkServer, 1000);

    server.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });

    server.on('exit', (code) => {
      if (!serverReady && code !== 0) {
        clearTimeout(timeout);
        reject(new Error(`Server exited with code ${code}`));
      }
    });
  });
}

/**
 * Run benchmarks in headless browser
 */
async function runBenchmarks(url, verbose, channel) {
  const browser = await chromium.launch({ headless: true, ...(channel ? { channel } : {}) });
  const context = await browser.newContext();
  const page = await context.newPage();

  const consoleLogs = [];
  const served = [];
  const captures = [];
  page.on('response', response => {
    if (response.request().resourceType() === 'script' || response.url().includes('room-build.json')) {
      captures.push(response.body().then(bytes => served.push({ url: response.url(), status: response.status(), sizeBytes: bytes.length, hash: sha256(bytes) }))
        .catch(error => served.push({ url: response.url(), error: error.message })));
    }
  });
  let benchmarkResults = null;

  // Collect console logs
  page.on('console', (msg) => {
    const text = msg.text();
    consoleLogs.push(text);

    // Capture JSON output
    if (text === '__BENCHMARK_JSON_START__') {
      consoleLogs.jsonStartIndex = consoleLogs.length;
    } else if (text === '__BENCHMARK_JSON_END__' && consoleLogs.jsonStartIndex) {
      const jsonLines = consoleLogs.slice(consoleLogs.jsonStartIndex, consoleLogs.length - 1);
      try {
        benchmarkResults = JSON.parse(jsonLines.join('\n'));
      } catch {
        // JSON parse failed, will get results from window object
      }
    }

    if (verbose) {
      console.log(`[browser] ${text}`);
    }
  });

  // Collect errors
  const pageErrors = [];
  page.on('pageerror', (error) => {
    pageErrors.push(error.message);
    if (verbose) {
      console.error(`[browser error] ${error.message}`);
    }
  });

  try {
    if (verbose) {
      console.log(`Navigating to ${url}...`);
    }

    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.evaluate(async () => {
      try { const response = await fetch('/room-build.json');
        window.__BENCHMARK_BUILD__ = response.ok && response.headers.get('content-type')?.includes('json') ? await response.json() : null;
      } catch { window.__BENCHMARK_BUILD__ = null; }
    });

    // Wait for benchmarks to complete
    if (verbose) {
      console.log('Waiting for benchmarks to complete...');
    }

    await page.waitForFunction(
      () => (window).__BENCHMARK_COMPLETE__ === true,
      undefined, { timeout: BENCHMARK_TIMEOUT }
    );

    // Get results from window object if not captured from console
    if (!benchmarkResults) {
      benchmarkResults = await page.evaluate(() => (window).__BENCHMARK_RESULTS__);
    }

    // Get baseline pass status
    const baselinePassed = await page.evaluate(() => (window).__BENCHMARK_BASELINE_PASSED__);

    const servedBuild = await page.evaluate(() => window.__BENCHMARK_BUILD__);
    await Promise.allSettled(captures);
    const browserVersion = browser.version();
    await browser.close();

    return {
      success: pageErrors.length === 0 && benchmarkResults?.allPassed === true,
      browserVersion, servedBuild, served,
      baselinePassed,
      results: benchmarkResults,
      consoleLogs,
      pageErrors,
    };
  } catch (err) {
    await browser.close();
    return {
      success: false,
      browserVersion: browser.version(), served,
      baselinePassed: false,
      results: benchmarkResults,
      consoleLogs,
      pageErrors,
      error: err.message,
    };
  }
}

/**
 * Format and print results
 */
function printResults(output, jsonOnly) {
  if (jsonOnly) {
    console.log(JSON.stringify({ ...output.results, execution: { ...output, results: undefined } }, null, 2));
    return;
  }

  console.log('\n' + '='.repeat(60));
  console.log('D4DA BENCHMARK CI RESULTS');
  console.log('='.repeat(60));

  if (output.error || output.pageErrors.length > 0) {
    console.log('\n[X] BENCHMARK EXECUTION FAILED');
    if (output.error) console.log(`    Error: ${output.error}`);
    if (output.pageErrors.length > 0) {
      console.log('    Page errors:');
      output.pageErrors.forEach((e) => console.log(`      - ${e}`));
    }
    if (!output.results) return;
  }

  const results = output.results;
  if (!results) {
    console.log('\n[X] NO RESULTS CAPTURED');
    return;
  }

  console.log(`\nTimestamp: ${results.timestamp}`);
  console.log(`\nBenchmark Summary:`);
  console.log(`  Total:  ${results.summary.total}`);
  console.log(`  Passed: ${results.summary.passed}`);
  console.log(`  Failed: ${results.summary.failed}`);

  console.log(`\nBaseline Comparison:`);
  console.log(`  Passed: ${results.summary.baselinePassed}`);
  console.log(`  Failed: ${results.summary.baselineFailed}`);

  console.log('\n' + '-'.repeat(60));
  console.log('Individual Results:');
  console.log('-'.repeat(60));

  for (const result of results.results) {
    const benchStatus = result.success ? '[OK]' : '[X]';
    const baselineStatus = result.baselineComparison?.passed ? '[OK]' : '[X]';

    console.log(`\n${benchStatus} ${result.name}`);

    if (result.error) {
      console.log(`    Error: ${result.error}`);
    }

    // Print key metrics
    const metrics = result.metrics;
    if (metrics.durationMs !== undefined) {
      console.log(`    Duration: ${metrics.durationMs.toFixed(2)}ms`);
    }
    if (metrics.fps !== undefined) {
      console.log(`    FPS: ${metrics.fps.toFixed(1)}`);
    }
    if (metrics.p99FrameMs !== undefined) {
      console.log(`    P99 Frame: ${metrics.p99FrameMs.toFixed(1)}ms`);
    }
    if (metrics.retrievedRows !== undefined) {
      console.log(`    Rows: ${metrics.retrievedRows}`);
    }
    if (metrics.totalDurationMs !== undefined && metrics.durationMs === undefined) {
      console.log(`    Total Duration: ${metrics.totalDurationMs.toFixed(2)}ms`);
    }

    // Print baseline comparison
    if (result.baselineComparison) {
      console.log(`    Baseline: ${baselineStatus}`);
      for (const threshold of result.baselineComparison.thresholds) {
        const trStatus = threshold.passed ? 'OK' : 'FAIL';
        const comparison = threshold.direction === 'lt' ? '<' : '>';
        const actualStr = Number.isNaN(threshold.actual) ? 'N/A' : threshold.actual.toFixed(2);
        console.log(
          `      ${trStatus}: ${threshold.description}: ${actualStr}${threshold.unit} (${comparison} ${threshold.threshold}${threshold.unit})`
        );
      }
    }
  }

  console.log('\n' + '='.repeat(60));

  if (output.baselinePassed) {
    console.log('[OK] ALL BASELINE CHECKS PASSED');
  } else {
    console.log('[X] BASELINE REGRESSION DETECTED');
  }

  console.log('='.repeat(60) + '\n');
}

/**
 * Main entry point
 */
async function main() {
  const config = parseArgs();
  let server = null;
  const run = await startRun(process.cwd(), 'benchmarks', process.argv, { url: config.url, channel: config.channel ?? 'playwright-chromium', timeoutMs: BENCHMARK_TIMEOUT });

  try {
    // Start preview server if needed
    if (config.startServer) {
      if (!config.jsonOutput) {
        console.log('Starting preview server...');
      }
      server = await startPreviewServer(config.verbose);
      if (!config.jsonOutput) {
        console.log('Preview server started.');
      }
    }

    // Run benchmarks
    if (!config.jsonOutput) {
      console.log(`Running benchmarks at ${config.url}...`);
    }

    const output = await runBenchmarks(config.url, config.verbose, config.channel);

    // Retain all logs, errors and attempted cases before reporting success or failure.
    await finishRun(run, { status: output.success && output.baselinePassed ? 'passed' : 'failed', ...output });
    if (!config.jsonOutput) console.log('Retained:', run.directory);
    printResults(output, config.jsonOutput);

    // Clean up server
    if (server) {
      server.kill();
    }

    // Exit with appropriate code
    if (!output.success) {
      console.error(output.results ? 'Benchmark checks failed; attempted results and errors are retained.' : 'Benchmark execution failed.');
      process.exit(1);
    }

    if (!output.baselinePassed) {
      console.error('Baseline regression detected. Benchmarks did not meet minimum thresholds.');
      process.exit(1);
    }

    if (!config.jsonOutput) {
      console.log('All benchmarks passed baseline checks.');
    }
    process.exit(0);
  } catch (err) {
    await finishRun(run, { status: 'failed', error: err.message }).catch(() => {});
    console.error('Fatal error:', err.message);
    if (server) {
      server.kill();
    }
    process.exit(1);
  }
}

main();
