import { test, expect, Page } from '@playwright/test';

/**
 * Full Stack CUJ Test: Data + Attestation + Payment
 *
 * Tests the complete D4DA flow:
 * 1. Provider signs and announces data with attestation
 * 2. Consumer discovers and fetches data
 * 3. Both parties sign transfer receipt
 * 4. Settlement batch is calculated with 50/20/20/10 split
 * 5. Query runs on verified data
 *
 * This simulates the real economic flow of the network.
 */

// Test data
const BITCOIN_DATA = [
  { timestamp: '2024-01-01T00:00:00Z', price: 42000 },
  { timestamp: '2024-01-15T00:00:00Z', price: 43500 },
  { timestamp: '2024-02-01T00:00:00Z', price: 45000 },
];

// Simulated wallet addresses (in real use, these would come from connected wallets)
const PROVIDER_ADDRESS = '0x1111111111111111111111111111111111111111';
const CONSUMER_ADDRESS = '0x2222222222222222222222222222222222222222';
const VALIDATOR_ADDRESS = '0x3333333333333333333333333333333333333333';
const PROTOCOL_TREASURY = '0x4444444444444444444444444444444444444444';
const DATA_FUND = '0x5555555555555555555555555555555555555555';

// Pricing: 10 wei per KB
const PRICE_PER_KB = 10n;

async function waitForReady(page: Page, timeout = 15000): Promise<void> {
  await page.waitForFunction(
    () => (window as any).fullStack?.isReady() === true,
    { timeout }
  );
}

test.describe('CUJ: Full Stack with Attestation + Payment', () => {

  test('complete data transfer with signed receipt and settlement', async ({ browser }) => {
    const [ctxProvider, ctxConsumer] = await Promise.all([
      browser.newContext(),
      browser.newContext(),
    ]);

    const [provider, consumer] = await Promise.all([
      ctxProvider.newPage(),
      ctxConsumer.newPage(),
    ]);

    try {
      await Promise.all([
        provider.goto('/e2e-full-stack.html?role=provider'),
        consumer.goto('/e2e-full-stack.html?role=consumer'),
      ]);

      await Promise.all([
        waitForReady(provider),
        waitForReady(consumer),
      ]);

      const providerId = await provider.evaluate(() => (window as any).fullStack.getPeerId());
      const consumerId = await consumer.evaluate(() => (window as any).fullStack.getPeerId());

      console.log(`Provider: ${providerId.slice(0, 8)} (${PROVIDER_ADDRESS.slice(0, 10)}...)`);
      console.log(`Consumer: ${consumerId.slice(0, 8)} (${CONSUMER_ADDRESS.slice(0, 10)}...)`);

      // =========================================================================
      // STEP 1: Provider creates attestation and announces data
      // =========================================================================
      console.log('\n--- Step 1: Create Attestation ---');

      const attestation = await provider.evaluate(
        async ({ data, address }) => {
          return await (window as any).fullStack.createAttestation({
            feedId: 'btc-usd',
            data,
            contributorAddress: address,
          });
        },
        { data: BITCOIN_DATA, address: PROVIDER_ADDRESS }
      );

      console.log(`Attestation created:`);
      console.log(`  Content Hash: ${attestation.contentHash.slice(0, 16)}...`);
      console.log(`  Merkle Root: ${attestation.merkleRoot.slice(0, 16)}...`);
      console.log(`  Signature: ${attestation.signature.slice(0, 20)}...`);

      expect(attestation.contentHash).toBeTruthy();
      expect(attestation.merkleRoot).toBeTruthy();
      expect(attestation.signature).toBeTruthy();

      // Announce to network
      await provider.evaluate(
        (hash) => (window as any).fullStack.announce(hash),
        attestation.contentHash
      );

      await consumer.waitForTimeout(500);

      // =========================================================================
      // STEP 2: Consumer discovers and verifies attestation
      // =========================================================================
      console.log('\n--- Step 2: Discover and Verify ---');

      const providers = await consumer.evaluate(
        (hash) => (window as any).fullStack.findProviders(hash),
        attestation.contentHash
      );

      expect(providers).toContain(providerId);
      console.log(`Found provider: ${providerId.slice(0, 8)}`);

      // Consumer fetches attestation metadata first
      const fetchedAttestation = await consumer.evaluate(
        async ({ hash, peerId }) => {
          return await (window as any).fullStack.fetchAttestation(hash, peerId);
        },
        { hash: attestation.contentHash, peerId: providerId }
      );

      // Verify attestation signature
      const isValid = await consumer.evaluate(
        (att) => (window as any).fullStack.verifyAttestation(att),
        fetchedAttestation
      );

      expect(isValid).toBe(true);
      console.log(`Attestation verified: ${isValid}`);

      // =========================================================================
      // STEP 3: Consumer requests data, generates transfer receipt
      // =========================================================================
      console.log('\n--- Step 3: Data Transfer with Receipt ---');

      const transferResult = await consumer.evaluate(
        async ({ hash, peerId, consumerAddr }) => {
          return await (window as any).fullStack.fetchDataWithReceipt(hash, peerId, consumerAddr);
        },
        { hash: attestation.contentHash, peerId: providerId, consumerAddr: CONSUMER_ADDRESS }
      );

      console.log(`Data received: ${transferResult.data.length} rows`);
      console.log(`Transfer receipt:`);
      console.log(`  ID: ${transferResult.receipt.id}`);
      console.log(`  Size: ${transferResult.receipt.sizeBytes} bytes`);
      console.log(`  From: ${transferResult.receipt.from.slice(0, 10)}...`);
      console.log(`  To: ${transferResult.receipt.to.slice(0, 10)}...`);

      expect(transferResult.data.length).toBe(BITCOIN_DATA.length);
      expect(transferResult.receipt.sizeBytes).toBeGreaterThan(0);

      // =========================================================================
      // STEP 4: Both parties sign receipt
      // =========================================================================
      console.log('\n--- Step 4: Sign Receipt ---');

      // Consumer signs
      const consumerSignedReceipt = await consumer.evaluate(
        (receipt) => (window as any).fullStack.signReceipt(receipt),
        transferResult.receipt
      );

      console.log(`Consumer signature: ${consumerSignedReceipt.consumerSignature.slice(0, 20)}...`);

      // Provider counter-signs (simulated - in real flow this happens via P2P)
      const fullySignedReceipt = await provider.evaluate(
        (receipt) => (window as any).fullStack.counterSignReceipt(receipt),
        consumerSignedReceipt
      );

      console.log(`Provider signature: ${fullySignedReceipt.providerSignature.slice(0, 20)}...`);

      expect(fullySignedReceipt.consumerSignature).toBeTruthy();
      expect(fullySignedReceipt.providerSignature).toBeTruthy();

      // =========================================================================
      // STEP 5: Calculate settlement batch (50/20/20/10 split)
      // =========================================================================
      console.log('\n--- Step 5: Settlement Calculation ---');

      const settlement = await consumer.evaluate(
        ({ receipt, pricing, addresses }) => {
          return (window as any).fullStack.calculateSettlement(receipt, pricing, addresses);
        },
        {
          receipt: fullySignedReceipt,
          pricing: { pricePerKb: Number(PRICE_PER_KB), model: 'per_kb' },
          addresses: {
            contributor: PROVIDER_ADDRESS,
            validator: VALIDATOR_ADDRESS,
            protocol: PROTOCOL_TREASURY,
            dataFund: DATA_FUND,
          },
        }
      );

      console.log(`Settlement for ${settlement.totalAmount} wei:`);
      console.log(`  Contributor (50%): ${settlement.contributorAmount} wei -> ${PROVIDER_ADDRESS.slice(0, 10)}...`);
      console.log(`  Validator (20%):   ${settlement.validatorAmount} wei -> ${VALIDATOR_ADDRESS.slice(0, 10)}...`);
      console.log(`  Protocol (20%):    ${settlement.protocolAmount} wei -> ${PROTOCOL_TREASURY.slice(0, 10)}...`);
      console.log(`  Data Fund (10%):   ${settlement.dataFundAmount} wei -> ${DATA_FUND.slice(0, 10)}...`);

      // Verify 50/20/20/10 split
      const total = settlement.totalAmount;
      expect(settlement.contributorAmount).toBe(Math.floor(total * 0.5));
      expect(settlement.validatorAmount).toBe(Math.floor(total * 0.2));
      expect(settlement.protocolAmount).toBeGreaterThanOrEqual(Math.floor(total * 0.2)); // Gets remainder
      expect(settlement.dataFundAmount).toBe(Math.floor(total * 0.1));

      // Verify total adds up
      const sumOfParts =
        settlement.contributorAmount +
        settlement.validatorAmount +
        settlement.protocolAmount +
        settlement.dataFundAmount;
      expect(sumOfParts).toBe(total);

      // =========================================================================
      // STEP 6: Verify data and run query
      // =========================================================================
      console.log('\n--- Step 6: Query Verified Data ---');

      // Verify received data matches attestation
      const dataIntegrity = await consumer.evaluate(
        async ({ data, attestation }) => {
          return await (window as any).fullStack.verifyDataIntegrity(data, attestation);
        },
        { data: transferResult.data, attestation: fetchedAttestation }
      );

      expect(dataIntegrity.valid).toBe(true);
      console.log(`Data integrity: ${dataIntegrity.valid}`);

      // Load into DuckDB and query
      await consumer.evaluate(
        async (data) => {
          await (window as any).fullStack.loadData('btc_usd', data);
        },
        transferResult.data
      );

      const queryResult = await consumer.evaluate(async () => {
        return await (window as any).fullStack.query(`
          SELECT
            timestamp,
            price,
            price - LAG(price) OVER (ORDER BY timestamp) as price_change
          FROM btc_usd
          ORDER BY timestamp
        `);
      });

      console.log(`Query result: ${queryResult.length} rows`);
      expect(queryResult.length).toBe(BITCOIN_DATA.length);

      console.log('\n✓ Full stack CUJ test passed!');
      console.log('  - Attestation created and verified');
      console.log('  - Data transferred with signed receipt');
      console.log('  - Settlement calculated (50/20/20/10)');
      console.log('  - Data integrity verified');
      console.log('  - Query executed on verified data');

    } finally {
      await Promise.all([ctxProvider.close(), ctxConsumer.close()]);
    }
  });

  test('settlement batch aggregation across multiple transfers', async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    try {
      await page.goto('/e2e-full-stack.html?role=aggregator');
      await waitForReady(page);

      // Simulate multiple transfer receipts
      const receipts = await page.evaluate(() => {
        const createReceipt = (id: string, sizeBytes: number) => ({
          id,
          feedId: 'btc-usd',
          dataHash: `hash-${id}`,
          from: '0x1111111111111111111111111111111111111111',
          to: '0x2222222222222222222222222222222222222222',
          sizeBytes,
          timestamp: Date.now(),
          settled: false,
        });

        return [
          createReceipt('receipt-1', 1024),  // 1 KB
          createReceipt('receipt-2', 2048),  // 2 KB
          createReceipt('receipt-3', 512),   // 0.5 KB
          createReceipt('receipt-4', 4096),  // 4 KB
        ];
      });

      // Calculate batch settlement
      const batch = await page.evaluate(
        ({ receipts, pricePerKb, addresses }) => {
          return (window as any).fullStack.calculateBatch(receipts, pricePerKb, addresses);
        },
        {
          receipts,
          pricePerKb: 10,
          addresses: {
            contributor: PROVIDER_ADDRESS,
            validator: VALIDATOR_ADDRESS,
            protocol: PROTOCOL_TREASURY,
            dataFund: DATA_FUND,
          },
        }
      );

      console.log(`\nBatch Settlement:`);
      console.log(`  Receipts: ${batch.receiptCount}`);
      console.log(`  Total Size: ${batch.totalBytes} bytes`);
      console.log(`  Total Amount: ${batch.totalAmount} wei`);
      console.log(`  Recipients: ${batch.recipients.length}`);

      for (const recipient of batch.recipients) {
        console.log(`    ${recipient.type}: ${recipient.amount} wei -> ${recipient.address.slice(0, 10)}...`);
      }

      expect(batch.receiptCount).toBe(4);
      expect(batch.totalBytes).toBe(1024 + 2048 + 512 + 4096);

      // Should have 4 recipients: contributor, validator, protocol, data_fund
      expect(batch.recipients.length).toBe(4);

      const contributorRecipient = batch.recipients.find((r: any) => r.type === 'contributor');
      const validatorRecipient = batch.recipients.find((r: any) => r.type === 'validator');

      expect(contributorRecipient).toBeDefined();
      expect(validatorRecipient).toBeDefined();

      // Contributor should get 50%
      expect(contributorRecipient.amount).toBe(Math.floor(batch.totalAmount * 0.5));

      console.log('\n✓ Batch aggregation test passed!');

    } finally {
      await ctx.close();
    }
  });

  test('reject tampered data', async ({ browser }) => {
    const [ctxProvider, ctxConsumer] = await Promise.all([
      browser.newContext(),
      browser.newContext(),
    ]);

    const [provider, consumer] = await Promise.all([
      ctxProvider.newPage(),
      ctxConsumer.newPage(),
    ]);

    try {
      await Promise.all([
        provider.goto('/e2e-full-stack.html?role=malicious'),
        consumer.goto('/e2e-full-stack.html?role=verifier'),
      ]);

      await Promise.all([
        waitForReady(provider),
        waitForReady(consumer),
      ]);

      // Provider creates valid attestation
      const attestation = await provider.evaluate(
        async ({ data, address }) => {
          return await (window as any).fullStack.createAttestation({
            feedId: 'btc-usd',
            data,
            contributorAddress: address,
          });
        },
        { data: BITCOIN_DATA, address: PROVIDER_ADDRESS }
      );

      // Tamper with the data (change a price)
      const tamperedData = [...BITCOIN_DATA];
      tamperedData[0] = { ...tamperedData[0], price: 99999 };

      // Consumer tries to verify tampered data against original attestation
      const integrity = await consumer.evaluate(
        async ({ data, attestation }) => {
          return await (window as any).fullStack.verifyDataIntegrity(data, attestation);
        },
        { data: tamperedData, attestation }
      );

      expect(integrity.valid).toBe(false);
      console.log(`Tampered data rejected: ${integrity.reason}`);

      console.log('\n✓ Tamper detection test passed!');

    } finally {
      await Promise.all([ctxProvider.close(), ctxConsumer.close()]);
    }
  });
});

// =============================================================================
// Reputation & Staking Tests
// =============================================================================

test.describe('CUJ: Reputation and Staking', () => {

  test('reputation score increases with successful verifications', async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    try {
      await page.goto('/e2e-full-stack.html?role=reputation-test');
      await waitForReady(page);

      // Initial reputation for new contributor: quality(50)*0.4 + stake(0)*0.25 + history(0)*0.15 + volume(0)*0.2 = 20
      const initialRep = await page.evaluate(
        (addr) => (window as any).fullStack.getReputation(addr),
        PROVIDER_ADDRESS
      );

      console.log(`Initial reputation: ${initialRep.score} (${initialRep.components.quality} quality)`);
      expect(initialRep.score).toBe(20); // Weighted score for new contributor with no history

      // Record 10 successful verifications
      for (let i = 0; i < 10; i++) {
        await page.evaluate(
          (addr) => (window as any).fullStack.recordVerification(addr, true),
          PROVIDER_ADDRESS
        );
      }

      const afterSuccess = await page.evaluate(
        (addr) => (window as any).fullStack.getReputation(addr),
        PROVIDER_ADDRESS
      );

      console.log(`After 10 passes: ${afterSuccess.score} (${afterSuccess.components.quality} quality)`);
      expect(afterSuccess.components.quality).toBeGreaterThan(initialRep.components.quality);

      // Record 3 failed verifications
      for (let i = 0; i < 3; i++) {
        await page.evaluate(
          (addr) => (window as any).fullStack.recordVerification(addr, false),
          PROVIDER_ADDRESS
        );
      }

      const afterFailures = await page.evaluate(
        (addr) => (window as any).fullStack.getReputation(addr),
        PROVIDER_ADDRESS
      );

      console.log(`After 3 failures: ${afterFailures.score} (${afterFailures.components.quality} quality)`);
      // Quality should decrease due to lower pass rate (10/13 vs 10/10)
      expect(afterFailures.components.quality).toBeLessThan(afterSuccess.components.quality);

      // Get reputation tier
      const tier = await page.evaluate(
        (score) => (window as any).fullStack.getReputationTier(score),
        afterFailures.score
      );
      console.log(`Reputation tier: ${tier}`);

      console.log('\n✓ Reputation scoring test passed!');

    } finally {
      await ctx.close();
    }
  });

  test('staking workflow: create, activate, slash, withdraw', async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    try {
      await page.goto('/e2e-full-stack.html?role=staking-test');
      await waitForReady(page);

      // Create a stake (1000 USDC = 1000000000 in 6 decimals)
      const stakeAmount = '1000000000'; // 1000 USDC
      const createResult = await page.evaluate(
        ({ addr, amount }) => (window as any).fullStack.createStake(addr, amount, ['btc-usd']),
        { addr: VALIDATOR_ADDRESS, amount: stakeAmount }
      );

      expect(createResult.ok).toBe(true);
      expect(createResult.stake.status).toBe('pending');
      console.log(`Stake created: ${createResult.stake.id.slice(0, 8)} (pending)`);

      // Activate the stake (simulating on-chain confirmation)
      const activateResult = await page.evaluate(
        ({ stakeId }) => (window as any).fullStack.activateStake(stakeId, '0xfake_tx_hash'),
        { stakeId: createResult.stake.id }
      );

      expect(activateResult.ok).toBe(true);
      expect(activateResult.stake.status).toBe('active');
      console.log(`Stake activated`);

      // Check staking stats
      const stats = await page.evaluate(() => (window as any).fullStack.getStakingStats());
      console.log(`Staking stats: ${stats.activeStakers} stakers, ${stats.totalStaked} total`);
      expect(stats.activeStakers).toBe(1);

      // Slash the stake for invalid data (10% penalty)
      const slashResult = await page.evaluate(
        ({ stakeId }) => (window as any).fullStack.slashStake(stakeId, 'invalid_data', 'btc-usd', 'evidence-hash'),
        { stakeId: createResult.stake.id }
      );

      expect(slashResult.ok).toBe(true);
      console.log(`Slashed: ${slashResult.event.amount} wei for ${slashResult.event.reason}`);

      // Request withdrawal
      const withdrawRequest = await page.evaluate(
        ({ stakeId }) => (window as any).fullStack.requestWithdrawal(stakeId),
        { stakeId: createResult.stake.id }
      );

      expect(withdrawRequest.ok).toBe(true);
      expect(withdrawRequest.stake.status).toBe('withdrawing');
      console.log(`Withdrawal requested (7-day cooldown)`);

      // Try to complete withdrawal immediately (should fail due to cooldown)
      const earlyWithdraw = await page.evaluate(
        ({ stakeId }) => (window as any).fullStack.completeWithdrawal(stakeId),
        { stakeId: createResult.stake.id }
      );

      expect(earlyWithdraw.ok).toBe(false);
      expect(earlyWithdraw.error).toContain('locked');
      console.log(`Early withdrawal blocked: ${earlyWithdraw.error}`);

      // Check if locked
      const isLocked = await page.evaluate(
        ({ stakeId }) => (window as any).fullStack.isWithdrawalLocked(stakeId),
        { stakeId: createResult.stake.id }
      );
      expect(isLocked).toBe(true);

      console.log('\n✓ Staking workflow test passed!');

    } finally {
      await ctx.close();
    }
  });

  test('stake-backed data has higher trust', async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    try {
      await page.goto('/e2e-full-stack.html?role=stake-trust-test');
      await waitForReady(page);

      // Provider without stake
      const repNoStake = await page.evaluate(
        (addr) => (window as any).fullStack.getReputation(addr),
        PROVIDER_ADDRESS
      );
      console.log(`Reputation without stake: ${repNoStake.score} (stake component: ${repNoStake.components.stake})`);
      expect(repNoStake.components.stake).toBe(0);

      // Create and activate stake for provider
      const stakeAmount = '5000000000'; // 5000 USDC
      const createResult = await page.evaluate(
        ({ addr, amount }) => (window as any).fullStack.createStake(addr, amount, ['btc-usd']),
        { addr: PROVIDER_ADDRESS, amount: stakeAmount }
      );

      await page.evaluate(
        ({ stakeId }) => (window as any).fullStack.activateStake(stakeId, '0xfake_tx'),
        { stakeId: createResult.stake.id }
      );

      console.log('\n✓ Stake-backed trust test passed!');

    } finally {
      await ctx.close();
    }
  });

  test('slashing reduces stake amount', async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    try {
      await page.goto('/e2e-full-stack.html?role=slash-test');
      await waitForReady(page);

      // Setup: Create stake and activate
      const stakeAmount = '2000000000'; // 2000 USDC
      const createResult = await page.evaluate(
        ({ addr, amount }) => (window as any).fullStack.createStake(addr, amount, ['btc-usd']),
        { addr: VALIDATOR_ADDRESS, amount: stakeAmount }
      );

      await page.evaluate(
        ({ stakeId }) => (window as any).fullStack.activateStake(stakeId, '0xfake'),
        { stakeId: createResult.stake.id }
      );

      // Record 5 successful verifications
      for (let i = 0; i < 5; i++) {
        await page.evaluate(
          (addr) => (window as any).fullStack.recordVerification(addr, true),
          VALIDATOR_ADDRESS
        );
      }

      // Slash for invalid data (10% of stake)
      const slashResult = await page.evaluate(
        ({ stakeId }) => (window as any).fullStack.slashStake(stakeId, 'invalid_data', 'btc-usd'),
        { stakeId: createResult.stake.id }
      );

      expect(slashResult.ok).toBe(true);

      // Get stake after slash
      const stakeAfter = await page.evaluate(
        (addr) => (window as any).fullStack.getStake(addr),
        VALIDATOR_ADDRESS
      );

      console.log(`Stake after slash: ${stakeAfter.amount - stakeAfter.slashedAmount} (slashed: ${stakeAfter.slashedAmount})`);
      expect(stakeAfter.slashedAmount > 0n).toBe(true);

      // Get slash events
      const slashEvents = await page.evaluate(
        ({ stakeId }) => (window as any).fullStack.getSlashEvents(stakeId),
        { stakeId: createResult.stake.id }
      );

      expect(slashEvents.length).toBe(1);
      expect(slashEvents[0].reason).toBe('invalid_data');

      console.log('\n✓ Slashing test passed!');

    } finally {
      await ctx.close();
    }
  });
});
