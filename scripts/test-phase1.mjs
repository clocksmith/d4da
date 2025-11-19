/**
 * Phase 1 Critical Prerequisites Validation Script
 * Tests Worker-based queries, Arrow IPC, and zero-copy transfers
 */

import { chromium } from 'playwright';

async function testPhase1Prerequisites() {
  console.log('🚀 Starting Phase 1 Prerequisites Test...\n');

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();

  // Collect console logs
  const logs = [];
  page.on('console', msg => {
    const text = msg.text();
    logs.push(text);
    if (text.includes('✓') || text.includes('✗') || text.includes('Worker')) {
      console.log(`  ${text}`);
    }
  });

  // Collect errors
  const errors = [];
  page.on('pageerror', error => {
    errors.push(error.message);
    console.error(`  ❌ Page Error: ${error.message}`);
  });

  try {
    console.log('📍 Navigating to test page...');
    await page.goto('http://localhost:5173/test-worker.html', { waitUntil: 'networkidle' });

    // Wait for test completion (look for final summary message)
    await page.waitForFunction(
      () => document.body.textContent.includes('ALL PHASE 1 CRITICAL PREREQUISITES VERIFIED'),
      { timeout: 10000 }
    );

    // Extract test results from page
    const results = await page.evaluate(() => {
      const logElements = Array.from(document.querySelectorAll('.log'));
      return {
        logs: logElements.map(el => ({ text: el.textContent, type: el.className })),
        success: document.body.textContent.includes('ALL PHASE 1 CRITICAL PREREQUISITES VERIFIED'),
        errorCount: logElements.filter(el => el.className.includes('error')).length,
        successCount: logElements.filter(el => el.className.includes('success')).length
      };
    });

    console.log('\n═══════════════════════════════════════════');
    if (results.success && results.errorCount === 0) {
      console.log('✅ PHASE 1 PREREQUISITES TEST: PASSED');
      console.log(`   • ${results.successCount} checks passed`);
      console.log('   • 0 errors detected');
      console.log('═══════════════════════════════════════════\n');

      // Extract performance metrics
      const perfLine = results.logs.find(l => l.text.includes('Performance:'));
      if (perfLine) {
        console.log(`📊 ${perfLine.text.split(']')[1].trim()}\n`);
      }

      await browser.close();
      process.exit(0);
    } else {
      console.log('❌ PHASE 1 PREREQUISITES TEST: FAILED');
      console.log(`   • ${results.successCount} checks passed`);
      console.log(`   • ${results.errorCount} errors detected`);
      console.log('═══════════════════════════════════════════\n');

      console.log('Failed checks:');
      results.logs
        .filter(l => l.type.includes('error'))
        .forEach(l => console.log(`  ${l.text}`));

      await browser.close();
      process.exit(1);
    }
  } catch (err) {
    console.error('\n❌ Test execution failed:');
    console.error(`   ${err.message}\n`);

    if (errors.length > 0) {
      console.error('Page errors:');
      errors.forEach(e => console.error(`  - ${e}`));
    }

    await browser.close();
    process.exit(1);
  }
}

// Run test
testPhase1Prerequisites().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
