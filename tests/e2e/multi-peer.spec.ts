import { test, expect, Page, Browser } from '@playwright/test';

/**
 * Multi-Peer E2E Tests
 *
 * These tests verify real WebRTC connections between browser tabs.
 * Each tab is a separate peer with its own WebRTC stack.
 *
 * Run with: npm run test:e2e
 */

// Helper to wait for peer to be ready
async function waitForPeerReady(page: Page, timeout = 10000): Promise<void> {
  await page.waitForFunction(
    () => (window as any).d4da?.isReady() === true,
    { timeout }
  );
}

// Helper to get peer ID
async function getPeerId(page: Page): Promise<string> {
  return page.evaluate(() => (window as any).d4da.getPeerId());
}

// Helper to announce content
async function announceContent(page: Page, content: string): Promise<string> {
  return page.evaluate(
    (c) => (window as any).d4da.announceContent(c),
    content
  );
}

// Helper to find providers
async function findProviders(page: Page, hash: string): Promise<string[]> {
  return page.evaluate(
    (h) => (window as any).d4da.findProviders(h),
    hash
  );
}

// Helper to send content to a peer
async function sendContent(
  page: Page,
  targetPeerId: string,
  content: string
): Promise<string> {
  return page.evaluate(
    ({ target, data }) => (window as any).d4da.sendContent(target, data),
    { target: targetPeerId, data: content }
  );
}

// Helper to wait for received data
async function waitForData(
  page: Page,
  hash: string,
  timeout = 10000
): Promise<string> {
  return page.evaluate(
    ({ h, t }) => (window as any).d4da.waitForData(h, t),
    { h: hash, t: timeout }
  );
}

// Helper to get received content
async function getReceivedContent(page: Page, hash: string): Promise<string | undefined> {
  return page.evaluate(
    (h) => (window as any).d4da.getReceivedContent(h),
    hash
  );
}

test.describe('Multi-Peer WebRTC', () => {
  test.describe.configure({ mode: 'serial' });

  test('two peers can connect to signaling server', async ({ browser }) => {
    // Create two browser contexts (like incognito windows)
    const context1 = await browser.newContext();
    const context2 = await browser.newContext();

    const page1 = await context1.newPage();
    const page2 = await context2.newPage();

    try {
      // Navigate to peer page
      await page1.goto('/e2e-peer.html?role=peer1');
      await page2.goto('/e2e-peer.html?role=peer2');

      // Wait for both to be ready
      await waitForPeerReady(page1);
      await waitForPeerReady(page2);

      // Get peer IDs
      const peerId1 = await getPeerId(page1);
      const peerId2 = await getPeerId(page2);

      expect(peerId1).toBeTruthy();
      expect(peerId2).toBeTruthy();
      expect(peerId1).not.toBe(peerId2);

      console.log(`Peer 1: ${peerId1.slice(0, 8)}...`);
      console.log(`Peer 2: ${peerId2.slice(0, 8)}...`);
    } finally {
      await context1.close();
      await context2.close();
    }
  });

  test('peer can announce content and be discovered', async ({ browser }) => {
    const context1 = await browser.newContext();
    const context2 = await browser.newContext();

    const provider = await context1.newPage();
    const consumer = await context2.newPage();

    try {
      await provider.goto('/e2e-peer.html?role=provider');
      await consumer.goto('/e2e-peer.html?role=consumer');

      await waitForPeerReady(provider);
      await waitForPeerReady(consumer);

      const providerId = await getPeerId(provider);
      console.log(`Provider: ${providerId.slice(0, 8)}...`);

      // Provider announces content
      const testContent = `Test content ${Date.now()}`;
      const contentHash = await announceContent(provider, testContent);
      console.log(`Announced: ${contentHash.slice(0, 16)}...`);

      // Wait for announcement to propagate
      await provider.waitForTimeout(500);

      // Consumer finds providers
      const providers = await findProviders(consumer, contentHash);
      console.log(`Found providers: ${providers.length}`);

      expect(providers).toContain(providerId);
    } finally {
      await context1.close();
      await context2.close();
    }
  });

  test('two peers can exchange data via WebRTC', async ({ browser }) => {
    const context1 = await browser.newContext();
    const context2 = await browser.newContext();

    const sender = await context1.newPage();
    const receiver = await context2.newPage();

    try {
      await sender.goto('/e2e-peer.html?role=sender');
      await receiver.goto('/e2e-peer.html?role=receiver');

      await waitForPeerReady(sender);
      await waitForPeerReady(receiver);

      const senderId = await getPeerId(sender);
      const receiverId = await getPeerId(receiver);

      console.log(`Sender: ${senderId.slice(0, 8)}...`);
      console.log(`Receiver: ${receiverId.slice(0, 8)}...`);

      // Send content from sender to receiver
      const testData = `Hello from sender! Timestamp: ${Date.now()}`;
      const hash = await sendContent(sender, receiverId, testData);
      console.log(`Sent content with hash: ${hash.slice(0, 16)}...`);

      // Wait for receiver to get the data
      const receivedData = await waitForData(receiver, hash, 15000);
      console.log(`Received: ${receivedData.slice(0, 30)}...`);

      expect(receivedData).toBe(testData);
    } finally {
      await context1.close();
      await context2.close();
    }
  });

  test('three peers can form a network', async ({ browser }) => {
    const contexts = await Promise.all([
      browser.newContext(),
      browser.newContext(),
      browser.newContext(),
    ]);

    const pages = await Promise.all(
      contexts.map((ctx, i) => ctx.newPage())
    );

    try {
      // Navigate all peers
      await Promise.all([
        pages[0].goto('/e2e-peer.html?role=peer-a'),
        pages[1].goto('/e2e-peer.html?role=peer-b'),
        pages[2].goto('/e2e-peer.html?role=peer-c'),
      ]);

      // Wait for all to be ready
      await Promise.all(pages.map((p) => waitForPeerReady(p)));

      const peerIds = await Promise.all(pages.map((p) => getPeerId(p)));
      console.log('Peer IDs:', peerIds.map((id) => id.slice(0, 8)));

      // All peers announce different content
      const hashes = await Promise.all([
        announceContent(pages[0], 'Content from peer A'),
        announceContent(pages[1], 'Content from peer B'),
        announceContent(pages[2], 'Content from peer C'),
      ]);

      console.log('Announced hashes:', hashes.map((h) => h.slice(0, 12)));

      // Wait for announcements to propagate
      await pages[0].waitForTimeout(500);

      // Each peer should be able to find the others as providers
      const providersForA = await findProviders(pages[1], hashes[0]);
      const providersForB = await findProviders(pages[2], hashes[1]);
      const providersForC = await findProviders(pages[0], hashes[2]);

      expect(providersForA).toContain(peerIds[0]);
      expect(providersForB).toContain(peerIds[1]);
      expect(providersForC).toContain(peerIds[2]);
    } finally {
      await Promise.all(contexts.map((ctx) => ctx.close()));
    }
  });

  test('data transfer between three peers', async ({ browser }) => {
    const contexts = await Promise.all([
      browser.newContext(),
      browser.newContext(),
      browser.newContext(),
    ]);

    const [hub, spoke1, spoke2] = await Promise.all(
      contexts.map((ctx) => ctx.newPage())
    );

    try {
      await Promise.all([
        hub.goto('/e2e-peer.html?role=hub'),
        spoke1.goto('/e2e-peer.html?role=spoke1'),
        spoke2.goto('/e2e-peer.html?role=spoke2'),
      ]);

      await Promise.all([
        waitForPeerReady(hub),
        waitForPeerReady(spoke1),
        waitForPeerReady(spoke2),
      ]);

      const hubId = await getPeerId(hub);
      const spoke1Id = await getPeerId(spoke1);
      const spoke2Id = await getPeerId(spoke2);

      console.log(`Hub: ${hubId.slice(0, 8)}`);
      console.log(`Spoke1: ${spoke1Id.slice(0, 8)}`);
      console.log(`Spoke2: ${spoke2Id.slice(0, 8)}`);

      // Hub sends different data to each spoke
      const data1 = `Data for spoke1: ${Date.now()}`;
      const data2 = `Data for spoke2: ${Date.now() + 1}`;

      const [hash1, hash2] = await Promise.all([
        sendContent(hub, spoke1Id, data1),
        sendContent(hub, spoke2Id, data2),
      ]);

      console.log(`Sent to spoke1: ${hash1.slice(0, 12)}`);
      console.log(`Sent to spoke2: ${hash2.slice(0, 12)}`);

      // Both spokes should receive their data
      const [received1, received2] = await Promise.all([
        waitForData(spoke1, hash1, 15000),
        waitForData(spoke2, hash2, 15000),
      ]);

      expect(received1).toBe(data1);
      expect(received2).toBe(data2);

      console.log('Both spokes received correct data');
    } finally {
      await Promise.all(contexts.map((ctx) => ctx.close()));
    }
  });

  test('peer reconnection after disconnect', async ({ browser }) => {
    const context1 = await browser.newContext();
    const context2 = await browser.newContext();

    const peer1 = await context1.newPage();
    let peer2 = await context2.newPage();

    try {
      await peer1.goto('/e2e-peer.html?role=persistent');
      await peer2.goto('/e2e-peer.html?role=transient');

      await waitForPeerReady(peer1);
      await waitForPeerReady(peer2);

      const peer1Id = await getPeerId(peer1);
      const peer2Id = await getPeerId(peer2);

      // Announce content from peer2
      const hash = await announceContent(peer2, 'Transient content');

      // Verify peer1 can find it
      let providers = await findProviders(peer1, hash);
      expect(providers).toContain(peer2Id);

      // Close peer2 (simulate disconnect)
      await peer2.close();
      console.log('Peer2 disconnected');

      // Wait for disconnect to propagate
      await peer1.waitForTimeout(1000);

      // Peer2 should no longer be a provider
      providers = await findProviders(peer1, hash);
      expect(providers).not.toContain(peer2Id);
      console.log('Peer2 no longer listed as provider');

      // Reconnect peer2
      peer2 = await context2.newPage();
      await peer2.goto('/e2e-peer.html?role=transient-reconnected');
      await waitForPeerReady(peer2);

      const newPeer2Id = await getPeerId(peer2);
      console.log(`Peer2 reconnected with new ID: ${newPeer2Id.slice(0, 8)}`);

      // Re-announce content
      const newHash = await announceContent(peer2, 'Reconnected content');
      await peer2.waitForTimeout(500);

      // Should be discoverable again
      providers = await findProviders(peer1, newHash);
      expect(providers).toContain(newPeer2Id);
      console.log('Reconnected peer is discoverable');
    } finally {
      await context1.close();
      await context2.close();
    }
  });
});

test.describe('Content Discovery', () => {
  test('multiple providers for same content', async ({ browser }) => {
    const contexts = await Promise.all([
      browser.newContext(),
      browser.newContext(),
      browser.newContext(),
      browser.newContext(),
    ]);

    const [searcher, ...providers] = await Promise.all(
      contexts.map((ctx) => ctx.newPage())
    );

    try {
      await Promise.all([
        searcher.goto('/e2e-peer.html?role=searcher'),
        providers[0].goto('/e2e-peer.html?role=provider1'),
        providers[1].goto('/e2e-peer.html?role=provider2'),
        providers[2].goto('/e2e-peer.html?role=provider3'),
      ]);

      await Promise.all([
        waitForPeerReady(searcher),
        ...providers.map((p) => waitForPeerReady(p)),
      ]);

      const providerIds = await Promise.all(
        providers.map((p) => getPeerId(p))
      );

      // All providers announce the same content
      const sharedContent = 'Shared popular content';
      await Promise.all(
        providers.map((p) => announceContent(p, sharedContent))
      );

      // Wait for announcements
      await searcher.waitForTimeout(500);

      // Searcher should find all providers
      const hash = await searcher.evaluate(async (content) => {
        const encoder = new TextEncoder();
        const data = encoder.encode(content);
        const hashBuffer = await crypto.subtle.digest('SHA-256', data);
        return Array.from(new Uint8Array(hashBuffer))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
      }, sharedContent);

      const foundProviders = await findProviders(searcher, hash);

      console.log(`Found ${foundProviders.length} providers for shared content`);
      expect(foundProviders.length).toBe(3);

      for (const providerId of providerIds) {
        expect(foundProviders).toContain(providerId);
      }
    } finally {
      await Promise.all(contexts.map((ctx) => ctx.close()));
    }
  });
});
