import { test, expect, Page } from '@playwright/test';

/**
 * Critical User Journey: Cross-Source ASOF JOIN
 *
 * This test simulates the real-world scenario where:
 * - Peer A serves Bitcoin price data
 * - Peer B serves Ethereum price data
 * - Peer C serves CPI inflation data
 * - Consumer discovers all peers, fetches data, and runs ASOF JOIN
 *
 * Query: "What was the inflation-adjusted crypto portfolio value over time?"
 */

// Test data representing time-series feeds
const BITCOIN_DATA = [
  { timestamp: '2024-01-01T00:00:00Z', price: 42000 },
  { timestamp: '2024-01-15T00:00:00Z', price: 43500 },
  { timestamp: '2024-02-01T00:00:00Z', price: 45000 },
  { timestamp: '2024-02-15T00:00:00Z', price: 52000 },
  { timestamp: '2024-03-01T00:00:00Z', price: 62000 },
];

const ETHEREUM_DATA = [
  { timestamp: '2024-01-01T00:00:00Z', price: 2200 },
  { timestamp: '2024-01-15T00:00:00Z', price: 2350 },
  { timestamp: '2024-02-01T00:00:00Z', price: 2500 },
  { timestamp: '2024-02-15T00:00:00Z', price: 2900 },
  { timestamp: '2024-03-01T00:00:00Z', price: 3400 },
];

const CPI_DATA = [
  { timestamp: '2024-01-01T00:00:00Z', value: 308.5 },  // Monthly CPI
  { timestamp: '2024-02-01T00:00:00Z', value: 310.1 },
  { timestamp: '2024-03-01T00:00:00Z', value: 311.2 },
];

// Helper to wait for peer ready
async function waitForPeerReady(page: Page, timeout = 15000): Promise<void> {
  await page.waitForFunction(
    () => (window as any).d4da?.isReady() === true,
    undefined, { timeout }
  );
}

// Helper to wait for catalog ready (DuckDB initialized)
async function waitForCatalogReady(page: Page, timeout = 30000): Promise<void> {
  await page.waitForFunction(
    () => (window as any).catalog?.isReady() === true,
    undefined, { timeout }
  );
}

test.describe('CUJ: Cross-Source ASOF JOIN', () => {
  test.describe.configure({ mode: 'serial' });

  test('multi-source data aggregation with ASOF JOIN', async ({ browser }) => {
    // Create 4 browser contexts: 3 providers + 1 consumer
    const [ctxBtc, ctxEth, ctxCpi, ctxConsumer] = await Promise.all([
      browser.newContext(),
      browser.newContext(),
      browser.newContext(),
      browser.newContext(),
    ]);

    const [btcPeer, ethPeer, cpiPeer, consumer] = await Promise.all([
      ctxBtc.newPage(),
      ctxEth.newPage(),
      ctxCpi.newPage(),
      ctxConsumer.newPage(),
    ]);

    try {
      // Navigate all peers to the CUJ test page
      await Promise.all([
        btcPeer.goto('/e2e-cuj.html?role=btc-provider'),
        ethPeer.goto('/e2e-cuj.html?role=eth-provider'),
        cpiPeer.goto('/e2e-cuj.html?role=cpi-provider'),
        consumer.goto('/e2e-cuj.html?role=consumer'),
      ]);

      // Wait for all peers to be ready
      await Promise.all([
        waitForPeerReady(btcPeer),
        waitForPeerReady(ethPeer),
        waitForPeerReady(cpiPeer),
        waitForPeerReady(consumer),
      ]);

      console.log('All 4 peers connected to signaling server');

      // Get peer IDs
      const [btcId, ethId, cpiId, consumerId] = await Promise.all([
        btcPeer.evaluate(() => (window as any).d4da.getPeerId()),
        ethPeer.evaluate(() => (window as any).d4da.getPeerId()),
        cpiPeer.evaluate(() => (window as any).d4da.getPeerId()),
        consumer.evaluate(() => (window as any).d4da.getPeerId()),
      ]);

      console.log(`BTC Provider: ${btcId.slice(0, 8)}`);
      console.log(`ETH Provider: ${ethId.slice(0, 8)}`);
      console.log(`CPI Provider: ${cpiId.slice(0, 8)}`);
      console.log(`Consumer: ${consumerId.slice(0, 8)}`);

      // Each provider announces their data feed
      const [btcHash, ethHash, cpiHash] = await Promise.all([
        btcPeer.evaluate((data) => (window as any).d4da.announceData('btc-usd', data), BITCOIN_DATA),
        ethPeer.evaluate((data) => (window as any).d4da.announceData('eth-usd', data), ETHEREUM_DATA),
        cpiPeer.evaluate((data) => (window as any).d4da.announceData('cpi', data), CPI_DATA),
      ]);

      console.log(`BTC feed hash: ${btcHash.slice(0, 16)}`);
      console.log(`ETH feed hash: ${ethHash.slice(0, 16)}`);
      console.log(`CPI feed hash: ${cpiHash.slice(0, 16)}`);

      // Discovery crosses independent sockets; a fixed sleep does not establish
      // announcement acceptance. Require each exact provider before fetching.
      await Promise.all([
        [btcHash, btcId], [ethHash, ethId], [cpiHash, cpiId],
      ].map(([hash, peerId]) => expect.poll(
        () => consumer.evaluate((h) => (window as any).d4da.findProviders(h), hash),
        { timeout: 15000 },
      ).toContain(peerId)));

      // Consumer discovers all data sources
      const [btcProviders, ethProviders, cpiProviders] = await Promise.all([
        consumer.evaluate((h) => (window as any).d4da.findProviders(h), btcHash),
        consumer.evaluate((h) => (window as any).d4da.findProviders(h), ethHash),
        consumer.evaluate((h) => (window as any).d4da.findProviders(h), cpiHash),
      ]);

      console.log(`Found BTC providers: ${btcProviders.length}`);
      console.log(`Found ETH providers: ${ethProviders.length}`);
      console.log(`Found CPI providers: ${cpiProviders.length}`);

      expect(btcProviders).toContain(btcId);
      expect(ethProviders).toContain(ethId);
      expect(cpiProviders).toContain(cpiId);

      // Consumer fetches data from each provider
      console.log('Fetching data from providers...');

      const [btcData, ethData, cpiData] = await Promise.all([
        consumer.evaluate(
          async ({ hash, peerId }) => (window as any).d4da.fetchData(hash, peerId),
          { hash: btcHash, peerId: btcId }
        ),
        consumer.evaluate(
          async ({ hash, peerId }) => (window as any).d4da.fetchData(hash, peerId),
          { hash: ethHash, peerId: ethId }
        ),
        consumer.evaluate(
          async ({ hash, peerId }) => (window as any).d4da.fetchData(hash, peerId),
          { hash: cpiHash, peerId: cpiId }
        ),
      ]);

      console.log(`Received BTC data: ${btcData.length} rows`);
      console.log(`Received ETH data: ${ethData.length} rows`);
      console.log(`Received CPI data: ${cpiData.length} rows`);

      expect(btcData.length).toBe(BITCOIN_DATA.length);
      expect(ethData.length).toBe(ETHEREUM_DATA.length);
      expect(cpiData.length).toBe(CPI_DATA.length);

      // Wait for catalog to be ready
      await waitForCatalogReady(consumer);

      // Load data into DuckDB
      await consumer.evaluate(
        async ({ btc, eth, cpi }) => {
          const catalog = (window as any).catalog;
          await catalog.loadFeed('btc_usd', btc);
          await catalog.loadFeed('eth_usd', eth);
          await catalog.loadFeed('cpi', cpi);
        },
        { btc: btcData, eth: ethData, cpi: cpiData }
      );

      console.log('Data loaded into DuckDB');

      // Run ASOF JOIN query: Inflation-adjusted portfolio value
      const queryResult = await consumer.evaluate(async () => {
        const catalog = (window as any).catalog;

        // Query: For each crypto price point, get the most recent CPI value
        // and calculate inflation-adjusted value (base: first CPI reading)
        const query = `
          WITH crypto_prices AS (
            SELECT
              timestamp,
              'BTC' as asset,
              price
            FROM btc_usd
            UNION ALL
            SELECT
              timestamp,
              'ETH' as asset,
              price
            FROM eth_usd
          ),
          with_cpi AS (
            SELECT
              cp.timestamp,
              cp.asset,
              cp.price,
              cpi.value as cpi_value
            FROM crypto_prices cp
            ASOF JOIN cpi
              ON cp.timestamp >= cpi.timestamp
          ),
          base_cpi AS (
            SELECT MIN(value) as base FROM cpi
          )
          SELECT
            CAST(timestamp AS VARCHAR) AS timestamp,
            asset,
            price as nominal_price,
            cpi_value,
            ROUND(price * (SELECT base FROM base_cpi) / cpi_value, 2) as real_price
          FROM with_cpi
          ORDER BY timestamp, asset
        `;

        return await catalog.query(query);
      });

      console.log('ASOF JOIN query result:', queryResult.length, 'rows');
      console.log('Sample row:', queryResult[0]);

      // Verify query results
      expect(queryResult.length).toBe(BITCOIN_DATA.length + ETHEREUM_DATA.length);

      // Check that ASOF JOIN worked - each price has a CPI value
      for (const row of queryResult) {
        expect(row.cpi_value).toBeDefined();
        expect(row.real_price).toBeDefined();
        expect(row.nominal_price).toBeGreaterThan(0);
      }

      // Verify inflation adjustment is working
      // Real price should be lower than nominal when CPI increases
      const marchBtc = queryResult.find(
        (r: any) => r.asset === 'BTC' && r.timestamp.includes('2024-03')
      );
      const janBtc = queryResult.find(
        (r: any) => r.asset === 'BTC' && r.timestamp.includes('2024-01-01')
      );

      console.log(`Jan BTC - Nominal: $${janBtc.nominal_price}, Real: $${janBtc.real_price}`);
      console.log(`Mar BTC - Nominal: $${marchBtc.nominal_price}, Real: $${marchBtc.real_price}`);

      // March nominal is higher, but real price accounts for inflation
      expect(marchBtc.nominal_price).toBeGreaterThan(janBtc.nominal_price);
      expect(marchBtc.real_price).toBeLessThan(marchBtc.nominal_price); // Inflation adjusted down

      console.log('✓ ASOF JOIN CUJ test passed!');

    } finally {
      await Promise.all([
        ctxBtc.close(),
        ctxEth.close(),
        ctxCpi.close(),
        ctxConsumer.close(),
      ]);
    }
  });

  test('temporal correlation query across feeds', async ({ browser }) => {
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
        provider.goto('/e2e-cuj.html?role=multi-provider'),
        consumer.goto('/e2e-cuj.html?role=analyst'),
      ]);

      await Promise.all([
        waitForPeerReady(provider),
        waitForPeerReady(consumer),
      ]);

      const providerId = await provider.evaluate(() => (window as any).d4da.getPeerId());

      // Provider announces both BTC and ETH data
      const [btcHash, ethHash] = await Promise.all([
        provider.evaluate((data) => (window as any).d4da.announceData('btc-usd', data), BITCOIN_DATA),
        provider.evaluate((data) => (window as any).d4da.announceData('eth-usd', data), ETHEREUM_DATA),
      ]);

      await consumer.waitForTimeout(500);

      // Consumer fetches both feeds
      const [btcData, ethData] = await Promise.all([
        consumer.evaluate(
          async ({ hash, peerId }) => (window as any).d4da.fetchData(hash, peerId),
          { hash: btcHash, peerId: providerId }
        ),
        consumer.evaluate(
          async ({ hash, peerId }) => (window as any).d4da.fetchData(hash, peerId),
          { hash: ethHash, peerId: providerId }
        ),
      ]);

      await waitForCatalogReady(consumer);

      // Load and query correlation
      const correlation = await consumer.evaluate(
        async ({ btc, eth }) => {
          const catalog = (window as any).catalog;
          await catalog.loadFeed('btc_usd', btc);
          await catalog.loadFeed('eth_usd', eth);

          // Calculate correlation between BTC and ETH price movements
          const query = `
            WITH joined AS (
              SELECT
                b.timestamp,
                b.price as btc_price,
                e.price as eth_price
              FROM btc_usd b
              ASOF JOIN eth_usd e
                ON b.timestamp >= e.timestamp
            ),
            with_returns AS (
              SELECT
                timestamp,
                btc_price,
                eth_price,
                (btc_price - LAG(btc_price) OVER (ORDER BY timestamp)) / LAG(btc_price) OVER (ORDER BY timestamp) as btc_return,
                (eth_price - LAG(eth_price) OVER (ORDER BY timestamp)) / LAG(eth_price) OVER (ORDER BY timestamp) as eth_return
              FROM joined
            )
            SELECT
              ROUND(CORR(btc_return, eth_return), 4) as correlation,
              COUNT(*) as data_points
            FROM with_returns
            WHERE btc_return IS NOT NULL
          `;

          return await catalog.query(query);
        },
        { btc: btcData, eth: ethData }
      );

      console.log('BTC-ETH correlation:', correlation[0]);

      expect(correlation[0].correlation).toBeDefined();
      expect(correlation[0].data_points).toBeGreaterThan(0);

      // BTC and ETH are typically highly correlated
      expect(Math.abs(correlation[0].correlation)).toBeGreaterThan(0.5);

      console.log('✓ Temporal correlation query passed!');

    } finally {
      await Promise.all([ctxProvider.close(), ctxConsumer.close()]);
    }
  });
});

test.describe('CUJ: Data Verification', () => {
  test('verify data integrity after P2P transfer', async ({ browser }) => {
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
        provider.goto('/e2e-cuj.html?role=provider'),
        consumer.goto('/e2e-cuj.html?role=verifier'),
      ]);

      await Promise.all([
        waitForPeerReady(provider),
        waitForPeerReady(consumer),
      ]);

      const providerId = await provider.evaluate(() => (window as any).d4da.getPeerId());

      // Provider announces data with known hash
      const originalData = BITCOIN_DATA;
      const hash = await provider.evaluate(
        (data) => (window as any).d4da.announceData('btc-test', data),
        originalData
      );

      await consumer.waitForTimeout(500);

      // Consumer fetches and verifies
      const receivedData = await consumer.evaluate(
        async ({ hash, peerId }) => (window as any).d4da.fetchData(hash, peerId),
        { hash, peerId: providerId }
      );

      // Verify data matches exactly
      expect(receivedData.length).toBe(originalData.length);

      for (let i = 0; i < originalData.length; i++) {
        expect(receivedData[i].timestamp).toBe(originalData[i].timestamp);
        expect(receivedData[i].price).toBe(originalData[i].price);
      }

      // Verify hash matches
      const verifiedHash = await consumer.evaluate(
        (data) => (window as any).d4da.computeHash(data),
        receivedData
      );

      expect(verifiedHash).toBe(hash);

      console.log('✓ Data integrity verification passed!');

    } finally {
      await Promise.all([ctxProvider.close(), ctxConsumer.close()]);
    }
  });
});
