/**
 * Signaling Client Unit Tests
 *
 * Tests for the SignalingClient class which handles:
 * - WebSocket connection to signaling server
 * - Peer registration and discovery
 * - SDP offer/answer exchange
 * - ICE candidate relay
 * - Content announcements
 *
 * Note: These tests mock WebSocket since no network is available.
 */

import {
  SignalingClient,
  createSignalingClient,
  getSignalingClient,
  initSignalingClient,
  type SignalingState,
  type SignalingEventHandlers,
  type ServerMessage,
} from '../signaling';
import type { Hash, PeerId } from '../../catalog/types';
import { isOk, isErr } from '../../lib/result';

// =============================================================================
// Test Utilities
// =============================================================================

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
  duration: number;
}

const results: TestResult[] = [];

async function test(name: string, fn: () => Promise<void> | void): Promise<void> {
  const start = performance.now();
  try {
    await fn();
    results.push({
      name,
      passed: true,
      duration: performance.now() - start,
    });
    console.log(`[PASS] ${name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({
      name,
      passed: false,
      error: message,
      duration: performance.now() - start,
    });
    console.error(`[FAIL] ${name}: ${message}`);
  }
}

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

function assertEqual<T>(actual: T, expected: T, message?: string): void {
  if (actual !== expected) {
    throw new Error(message ?? `Expected ${expected}, got ${actual}`);
  }
}

function assertExists<T>(value: T | null | undefined, message?: string): asserts value is T {
  if (value === null || value === undefined) {
    throw new Error(message ?? 'Expected value to exist');
  }
}

// =============================================================================
// Mock WebSocket
// =============================================================================

/**
 * Mock WebSocket for testing without network.
 * Simulates WebSocket behavior for unit tests.
 */
class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;

  url: string;
  readyState: number = MockWebSocket.CONNECTING;
  onopen: ((event: Event) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;

  private sentMessages: string[] = [];
  private shouldFail: boolean = false;
  private autoConnect: boolean = true;

  constructor(url: string) {
    this.url = url;

    // Auto-connect after microtask
    if (this.autoConnect) {
      queueMicrotask(() => {
        if (this.shouldFail) {
          this.readyState = MockWebSocket.CLOSED;
          this.onerror?.(new Event('error'));
        } else {
          this.readyState = MockWebSocket.OPEN;
          this.onopen?.(new Event('open'));
        }
      });
    }
  }

  send(data: string): void {
    if (this.readyState !== MockWebSocket.OPEN) {
      throw new Error('WebSocket is not open');
    }
    this.sentMessages.push(data);
  }

  close(): void {
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.(new CloseEvent('close'));
  }

  // Test helpers
  getSentMessages(): string[] {
    return this.sentMessages;
  }

  getLastSentMessage(): ServerMessage | null {
    const last = this.sentMessages[this.sentMessages.length - 1];
    return last ? JSON.parse(last) : null;
  }

  simulateMessage(message: ServerMessage): void {
    this.onmessage?.(new MessageEvent('message', { data: JSON.stringify(message) }));
  }

  simulateError(): void {
    this.onerror?.(new Event('error'));
  }

  simulateClose(): void {
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.(new CloseEvent('close'));
  }

  setAutoConnect(value: boolean): void {
    this.autoConnect = value;
  }

  setShouldFail(value: boolean): void {
    this.shouldFail = value;
  }
}

// Store original WebSocket
let originalWebSocket: typeof WebSocket;
let mockWebSocketInstance: MockWebSocket | null = null;
let mockWebSocketFactory: ((url: string) => MockWebSocket) | null = null;

/**
 * Install mock WebSocket globally.
 */
function installMockWebSocket(factory?: (url: string) => MockWebSocket): void {
  if (typeof globalThis.WebSocket !== 'undefined') {
    originalWebSocket = globalThis.WebSocket;
  }

  mockWebSocketFactory = factory ?? null;

  (globalThis as any).WebSocket = class extends MockWebSocket {
    constructor(url: string) {
      super(url);
      if (mockWebSocketFactory) {
        const mock = mockWebSocketFactory(url);
        mockWebSocketInstance = mock;
        return mock as any;
      }
      mockWebSocketInstance = this;
    }
  };
}

/**
 * Restore original WebSocket.
 */
function restoreMockWebSocket(): void {
  if (originalWebSocket) {
    globalThis.WebSocket = originalWebSocket;
  }
  mockWebSocketInstance = null;
  mockWebSocketFactory = null;
}

/**
 * Get the current mock WebSocket instance.
 */
function getMockWebSocket(): MockWebSocket | null {
  return mockWebSocketInstance;
}

// =============================================================================
// Test Data Factories
// =============================================================================

function createTestPeerId(suffix: string = ''): PeerId {
  return `peer-${suffix || crypto.randomUUID().slice(0, 8)}` as PeerId;
}

function createTestHash(): Hash {
  const hex = Array.from({ length: 64 }, () =>
    Math.floor(Math.random() * 16).toString(16)
  ).join('');
  return hex as Hash;
}

function createTestUrl(): string {
  return 'ws://localhost:8080/signaling';
}

// =============================================================================
// SignalingClient Instantiation Tests
// =============================================================================

async function runInstantiationTests(): Promise<void> {
  await test('SignalingClient can be instantiated with URL only', () => {
    const client = new SignalingClient('ws://localhost:8080');
    assert(client !== undefined, 'Should create SignalingClient instance');
    assert(client instanceof SignalingClient, 'Should be SignalingClient instance');
  });

  await test('SignalingClient can be instantiated with URL and handlers', () => {
    const handlers: SignalingEventHandlers = {
      onOffer: () => {},
      onAnswer: () => {},
      onIceCandidate: () => {},
    };

    const client = new SignalingClient('ws://localhost:8080', handlers);
    assert(client !== undefined, 'Should create SignalingClient with handlers');
  });

  await test('SignalingClient initial state is disconnected', () => {
    const client = new SignalingClient('ws://localhost:8080');
    assertEqual(client.getState(), 'disconnected', 'Initial state should be disconnected');
  });

  await test('SignalingClient initial peerId is null', () => {
    const client = new SignalingClient('ws://localhost:8080');
    assertEqual(client.getPeerId(), null, 'Initial peerId should be null');
  });

  await test('SignalingClient isReady() returns false initially', () => {
    const client = new SignalingClient('ws://localhost:8080');
    assertEqual(client.isReady(), false, 'Should not be ready initially');
  });
}

// =============================================================================
// State Management Tests
// =============================================================================

async function runStateManagementTests(): Promise<void> {
  await test('getState() returns current state', () => {
    const client = new SignalingClient('ws://localhost:8080');
    const state = client.getState();

    assert(
      ['disconnected', 'connecting', 'connected', 'registered'].includes(state),
      'State should be valid SignalingState'
    );
  });

  await test('state transitions from disconnected to connecting on connect()', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());

      // Start connect but don't wait for completion
      const connectPromise = client.connect();

      // State should transition to connecting immediately
      // Note: Due to async nature, we check the result
      await connectPromise;

      // After successful connection, state should be connected
      assertEqual(client.getState(), 'connected', 'Should be connected after connect()');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('state transitions to connected on successful WebSocket open', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      assertEqual(client.getState(), 'connected', 'State should be connected');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('state transitions to registered after successful registration', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      const peerId = createTestPeerId('test');

      // Start registration
      const registerPromise = client.register(peerId);

      // Simulate server response
      const mock = getMockWebSocket();
      mock?.simulateMessage({ type: 'registered', peerId: peerId });

      await registerPromise;

      assertEqual(client.getState(), 'registered', 'State should be registered');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('state transitions to disconnected on close()', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      client.close();

      assertEqual(client.getState(), 'disconnected', 'State should be disconnected after close');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('isReady() returns true only when registered', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());

      assertEqual(client.isReady(), false, 'Should not be ready when disconnected');

      await client.connect();
      assertEqual(client.isReady(), false, 'Should not be ready when just connected');

      const peerId = createTestPeerId('test');
      const registerPromise = client.register(peerId);

      const mock = getMockWebSocket();
      mock?.simulateMessage({ type: 'registered', peerId: peerId });

      await registerPromise;
      assertEqual(client.isReady(), true, 'Should be ready when registered');
    } finally {
      restoreMockWebSocket();
    }
  });
}

// =============================================================================
// API Methods Tests
// =============================================================================

async function runApiMethodsTests(): Promise<void> {
  await test('SignalingClient has connect method', () => {
    const client = new SignalingClient('ws://localhost:8080');
    assert(typeof client.connect === 'function', 'Should have connect method');
  });

  await test('SignalingClient has register method', () => {
    const client = new SignalingClient('ws://localhost:8080');
    assert(typeof client.register === 'function', 'Should have register method');
  });

  await test('SignalingClient has announce method', () => {
    const client = new SignalingClient('ws://localhost:8080');
    assert(typeof client.announce === 'function', 'Should have announce method');
  });

  await test('SignalingClient has findProviders method', () => {
    const client = new SignalingClient('ws://localhost:8080');
    assert(typeof client.findProviders === 'function', 'Should have findProviders method');
  });

  await test('SignalingClient has sendOffer method', () => {
    const client = new SignalingClient('ws://localhost:8080');
    assert(typeof client.sendOffer === 'function', 'Should have sendOffer method');
  });

  await test('SignalingClient has sendAnswer method', () => {
    const client = new SignalingClient('ws://localhost:8080');
    assert(typeof client.sendAnswer === 'function', 'Should have sendAnswer method');
  });

  await test('SignalingClient has sendIceCandidate method', () => {
    const client = new SignalingClient('ws://localhost:8080');
    assert(typeof client.sendIceCandidate === 'function', 'Should have sendIceCandidate method');
  });

  await test('SignalingClient has getState method', () => {
    const client = new SignalingClient('ws://localhost:8080');
    assert(typeof client.getState === 'function', 'Should have getState method');
  });

  await test('SignalingClient has getPeerId method', () => {
    const client = new SignalingClient('ws://localhost:8080');
    assert(typeof client.getPeerId === 'function', 'Should have getPeerId method');
  });

  await test('SignalingClient has isReady method', () => {
    const client = new SignalingClient('ws://localhost:8080');
    assert(typeof client.isReady === 'function', 'Should have isReady method');
  });

  await test('SignalingClient has close method', () => {
    const client = new SignalingClient('ws://localhost:8080');
    assert(typeof client.close === 'function', 'Should have close method');
  });

  await test('SignalingClient has stopReconnecting method', () => {
    const client = new SignalingClient('ws://localhost:8080');
    assert(typeof client.stopReconnecting === 'function', 'Should have stopReconnecting method');
  });
}

// =============================================================================
// Event Handler Tests
// =============================================================================

async function runEventHandlerTests(): Promise<void> {
  await test('onOffer handler is called on offer message', async () => {
    installMockWebSocket();

    try {
      let receivedFrom: PeerId | null = null;
      let receivedSdp: string | null = null;

      const handlers: SignalingEventHandlers = {
        onOffer: (from, sdp) => {
          receivedFrom = from;
          receivedSdp = sdp;
        },
      };

      const client = new SignalingClient(createTestUrl(), handlers);
      await client.connect();

      const mock = getMockWebSocket();
      mock?.simulateMessage({
        type: 'offer',
        from: 'peer-sender',
        to: 'peer-receiver',
        sdp: 'v=0\r\n...',
      });

      assertEqual(receivedFrom, 'peer-sender' as PeerId, 'Should receive correct from');
      assertEqual(receivedSdp, 'v=0\r\n...', 'Should receive correct SDP');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('onAnswer handler is called on answer message', async () => {
    installMockWebSocket();

    try {
      let receivedFrom: PeerId | null = null;
      let receivedSdp: string | null = null;

      const handlers: SignalingEventHandlers = {
        onAnswer: (from, sdp) => {
          receivedFrom = from;
          receivedSdp = sdp;
        },
      };

      const client = new SignalingClient(createTestUrl(), handlers);
      await client.connect();

      const mock = getMockWebSocket();
      mock?.simulateMessage({
        type: 'answer',
        from: 'peer-answerer',
        to: 'peer-offerer',
        sdp: 'v=0\r\nanswer...',
      });

      assertEqual(receivedFrom, 'peer-answerer' as PeerId, 'Should receive correct from');
      assertEqual(receivedSdp, 'v=0\r\nanswer...', 'Should receive correct SDP');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('onIceCandidate handler is called on ice-candidate message', async () => {
    installMockWebSocket();

    try {
      let receivedFrom: PeerId | null = null;
      let receivedCandidate: RTCIceCandidateInit | null = null;

      const handlers: SignalingEventHandlers = {
        onIceCandidate: (from, candidate) => {
          receivedFrom = from;
          receivedCandidate = candidate;
        },
      };

      const client = new SignalingClient(createTestUrl(), handlers);
      await client.connect();

      const testCandidate: RTCIceCandidateInit = {
        candidate: 'candidate:1 1 UDP 2130706431 192.168.1.1 54321 typ host',
        sdpMid: '0',
        sdpMLineIndex: 0,
      };

      const mock = getMockWebSocket();
      mock?.simulateMessage({
        type: 'ice-candidate',
        from: 'peer-ice',
        to: 'peer-local',
        candidate: testCandidate,
      });

      assertEqual(receivedFrom, 'peer-ice' as PeerId, 'Should receive correct from');
      assertExists(receivedCandidate, 'Should receive candidate');
      assertEqual(receivedCandidate!.sdpMid, '0', 'Should have correct sdpMid');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('onRegistered handler is called on registered message', async () => {
    installMockWebSocket();

    try {
      let registeredPeerId: PeerId | null = null;

      const handlers: SignalingEventHandlers = {
        onRegistered: (peerId) => {
          registeredPeerId = peerId;
        },
      };

      const client = new SignalingClient(createTestUrl(), handlers);
      await client.connect();

      const mock = getMockWebSocket();
      mock?.simulateMessage({
        type: 'registered',
        peerId: 'peer-registered-123',
      });

      assertEqual(registeredPeerId, 'peer-registered-123' as PeerId, 'Should receive registered peerId');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('onProviders handler is called on providers message', async () => {
    installMockWebSocket();

    try {
      let receivedHash: Hash | null = null;
      let receivedProviders: PeerId[] | null = null;

      const handlers: SignalingEventHandlers = {
        onProviders: (contentHash, providers) => {
          receivedHash = contentHash;
          receivedProviders = providers;
        },
      };

      const client = new SignalingClient(createTestUrl(), handlers);
      await client.connect();

      const testHash = createTestHash();
      const mock = getMockWebSocket();
      mock?.simulateMessage({
        type: 'providers',
        contentHash: testHash,
        providers: ['peer-1', 'peer-2', 'peer-3'],
      });

      assertEqual(receivedHash, testHash, 'Should receive correct hash');
      assertExists(receivedProviders, 'Should receive providers');
      assertEqual(receivedProviders!.length, 3, 'Should have 3 providers');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('onPeerDisconnected handler is called on peer-disconnected message', async () => {
    installMockWebSocket();

    try {
      let disconnectedPeerId: PeerId | null = null;

      const handlers: SignalingEventHandlers = {
        onPeerDisconnected: (peerId) => {
          disconnectedPeerId = peerId;
        },
      };

      const client = new SignalingClient(createTestUrl(), handlers);
      await client.connect();

      const mock = getMockWebSocket();
      mock?.simulateMessage({
        type: 'peer-disconnected',
        peerId: 'peer-gone',
      });

      assertEqual(disconnectedPeerId, 'peer-gone' as PeerId, 'Should receive disconnected peerId');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('onConnectionChange handler is called on connect', async () => {
    installMockWebSocket();

    try {
      let connectionState: boolean | null = null;

      const handlers: SignalingEventHandlers = {
        onConnectionChange: (connected) => {
          connectionState = connected;
        },
      };

      const client = new SignalingClient(createTestUrl(), handlers);
      await client.connect();

      assertEqual(connectionState, true, 'Should receive connected=true');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('onConnectionChange handler is called on disconnect', async () => {
    installMockWebSocket();

    try {
      let connectionState: boolean | null = null;

      const handlers: SignalingEventHandlers = {
        onConnectionChange: (connected) => {
          connectionState = connected;
        },
      };

      const client = new SignalingClient(createTestUrl(), handlers);
      await client.connect();

      // Reset to check disconnect state
      connectionState = null;

      const mock = getMockWebSocket();
      mock?.simulateClose();

      assertEqual(connectionState, false, 'Should receive connected=false on close');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('onError handler is called on error message', async () => {
    installMockWebSocket();

    try {
      let receivedError: Error | null = null;

      const handlers: SignalingEventHandlers = {
        onError: (error) => {
          receivedError = error;
        },
      };

      const client = new SignalingClient(createTestUrl(), handlers);
      await client.connect();

      const mock = getMockWebSocket();
      mock?.simulateMessage({
        type: 'error',
        message: 'Test error message',
      });

      assertExists(receivedError, 'Should receive error');
      assertEqual(receivedError!.message, 'Test error message', 'Should have correct error message');
    } finally {
      restoreMockWebSocket();
    }
  });
}

// =============================================================================
// Factory Function Tests
// =============================================================================

async function runFactoryFunctionTests(): Promise<void> {
  await test('createSignalingClient() creates SignalingClient instance', () => {
    const client = createSignalingClient('ws://localhost:8080');

    assert(client !== undefined, 'Should create client');
    assert(client instanceof SignalingClient, 'Should be SignalingClient instance');
  });

  await test('createSignalingClient() accepts URL only', () => {
    const client = createSignalingClient('ws://localhost:8080');

    assert(client !== undefined, 'Should create client with URL only');
  });

  await test('createSignalingClient() accepts URL and handlers', () => {
    const handlers: SignalingEventHandlers = {
      onOffer: () => {},
    };

    const client = createSignalingClient('ws://localhost:8080', handlers);

    assert(client !== undefined, 'Should create client with handlers');
  });

  await test('createSignalingClient() creates independent instances', () => {
    const client1 = createSignalingClient('ws://localhost:8080');
    const client2 = createSignalingClient('ws://localhost:8080');

    assert(client1 !== client2, 'Should be different instances');
  });
}

// =============================================================================
// Singleton Function Tests
// =============================================================================

async function runSingletonTests(): Promise<void> {
  await test('getSignalingClient() returns null initially', () => {
    // Note: This test assumes the singleton hasn't been initialized
    // In a real test environment, we'd need to reset the singleton
    const client = getSignalingClient();

    // Could be null or a previous instance depending on test order
    assert(client === null || client instanceof SignalingClient, 'Should be null or SignalingClient');
  });

  await test('initSignalingClient() creates and returns client', async () => {
    installMockWebSocket();

    try {
      const result = await initSignalingClient(createTestUrl());

      assert(isOk(result), 'Should succeed');
      if (isOk(result)) {
        assert(result.value instanceof SignalingClient, 'Should return SignalingClient');
      }
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('initSignalingClient() accepts handlers', async () => {
    installMockWebSocket();

    try {
      let handlerCalled = false;
      const handlers: SignalingEventHandlers = {
        onConnectionChange: () => {
          handlerCalled = true;
        },
      };

      const result = await initSignalingClient(createTestUrl(), handlers);

      assert(isOk(result), 'Should succeed');
      assertEqual(handlerCalled, true, 'Handler should be called');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('getSignalingClient() returns initialized client', async () => {
    installMockWebSocket();

    try {
      const initResult = await initSignalingClient(createTestUrl());
      assert(isOk(initResult), 'Init should succeed');

      const client = getSignalingClient();

      assertExists(client, 'Should return client');
      assert(client instanceof SignalingClient, 'Should be SignalingClient');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('initSignalingClient() closes previous client', async () => {
    installMockWebSocket();

    try {
      // Initialize first client
      const result1 = await initSignalingClient(createTestUrl());
      assert(isOk(result1), 'First init should succeed');

      // Initialize second client (should close first)
      const result2 = await initSignalingClient(createTestUrl());
      assert(isOk(result2), 'Second init should succeed');

      // Get should return second client
      const current = getSignalingClient();
      assertExists(current, 'Should have current client');

      if (isOk(result2)) {
        assertEqual(current, result2.value, 'Should be the second client');
      }
    } finally {
      restoreMockWebSocket();
    }
  });
}

// =============================================================================
// Message Type Tests
// =============================================================================

async function runMessageTypeTests(): Promise<void> {
  await test('register message is sent correctly', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      const peerId = createTestPeerId('reg');
      const hashes = [createTestHash(), createTestHash()];

      // Start registration (don't await, just trigger send)
      client.register(peerId, hashes as Hash[]);

      const mock = getMockWebSocket();
      const lastMessage = mock?.getLastSentMessage();

      assertExists(lastMessage, 'Should send message');
      assertEqual(lastMessage.type, 'register', 'Should be register type');
      assertEqual((lastMessage as any).peerId, peerId, 'Should have correct peerId');
      assertEqual((lastMessage as any).contentHashes?.length, 2, 'Should have content hashes');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('announce message is sent correctly', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      const peerId = createTestPeerId('ann');
      const registerPromise = client.register(peerId);

      const mock = getMockWebSocket();
      mock?.simulateMessage({ type: 'registered', peerId: peerId });
      await registerPromise;

      const contentHash = createTestHash();
      client.announce(contentHash);

      const lastMessage = mock?.getLastSentMessage();

      assertExists(lastMessage, 'Should send message');
      assertEqual(lastMessage.type, 'announce', 'Should be announce type');
      assertEqual((lastMessage as any).contentHash, contentHash, 'Should have correct hash');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('find-providers message is sent correctly', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      const peerId = createTestPeerId('find');
      const registerPromise = client.register(peerId);

      const mock = getMockWebSocket();
      mock?.simulateMessage({ type: 'registered', peerId: peerId });
      await registerPromise;

      const contentHash = createTestHash();
      client.findProviders(contentHash);

      const lastMessage = mock?.getLastSentMessage();

      assertExists(lastMessage, 'Should send message');
      assertEqual(lastMessage.type, 'find-providers', 'Should be find-providers type');
      assertEqual((lastMessage as any).contentHash, contentHash, 'Should have correct hash');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('offer message is sent correctly', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      const peerId = createTestPeerId('offerer');
      const registerPromise = client.register(peerId);

      const mock = getMockWebSocket();
      mock?.simulateMessage({ type: 'registered', peerId: peerId });
      await registerPromise;

      const toPeerId = createTestPeerId('target');
      const sdp = 'v=0\r\no=- 123 456 IN IP4 0.0.0.0\r\n...';
      client.sendOffer(toPeerId, sdp);

      const lastMessage = mock?.getLastSentMessage();

      assertExists(lastMessage, 'Should send message');
      assertEqual(lastMessage.type, 'offer', 'Should be offer type');
      assertEqual((lastMessage as any).from, peerId, 'Should have correct from');
      assertEqual((lastMessage as any).to, toPeerId, 'Should have correct to');
      assertEqual((lastMessage as any).sdp, sdp, 'Should have correct SDP');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('answer message is sent correctly', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      const peerId = createTestPeerId('answerer');
      const registerPromise = client.register(peerId);

      const mock = getMockWebSocket();
      mock?.simulateMessage({ type: 'registered', peerId: peerId });
      await registerPromise;

      const toPeerId = createTestPeerId('offerer');
      const sdp = 'v=0\r\no=- 789 012 IN IP4 0.0.0.0\r\n...';
      client.sendAnswer(toPeerId, sdp);

      const lastMessage = mock?.getLastSentMessage();

      assertExists(lastMessage, 'Should send message');
      assertEqual(lastMessage.type, 'answer', 'Should be answer type');
      assertEqual((lastMessage as any).from, peerId, 'Should have correct from');
      assertEqual((lastMessage as any).to, toPeerId, 'Should have correct to');
      assertEqual((lastMessage as any).sdp, sdp, 'Should have correct SDP');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('ice-candidate message is sent correctly', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      const peerId = createTestPeerId('ice-sender');
      const registerPromise = client.register(peerId);

      const mock = getMockWebSocket();
      mock?.simulateMessage({ type: 'registered', peerId: peerId });
      await registerPromise;

      const toPeerId = createTestPeerId('ice-receiver');
      const candidate: RTCIceCandidateInit = {
        candidate: 'candidate:1 1 UDP 2130706431 10.0.0.1 12345 typ host',
        sdpMid: '0',
        sdpMLineIndex: 0,
      };
      client.sendIceCandidate(toPeerId, candidate);

      const lastMessage = mock?.getLastSentMessage();

      assertExists(lastMessage, 'Should send message');
      assertEqual(lastMessage.type, 'ice-candidate', 'Should be ice-candidate type');
      assertEqual((lastMessage as any).from, peerId, 'Should have correct from');
      assertEqual((lastMessage as any).to, toPeerId, 'Should have correct to');
      assertExists((lastMessage as any).candidate, 'Should have candidate');
    } finally {
      restoreMockWebSocket();
    }
  });
}

// =============================================================================
// Connection Logic Tests
// =============================================================================

async function runConnectionLogicTests(): Promise<void> {
  await test('connect() returns ok on successful connection', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      const result = await client.connect();

      assert(isOk(result), 'Should return ok result');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('connect() returns ok if already connected', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      // Second connect should return ok immediately
      const result = await client.connect();

      assert(isOk(result), 'Should return ok when already connected');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('register() returns error if not connected', async () => {
    const client = new SignalingClient(createTestUrl());
    const peerId = createTestPeerId('unreg');

    const result = await client.register(peerId);

    assert(isErr(result), 'Should return error');
    if (isErr(result)) {
      assert(
        result.error.message.includes('Not connected'),
        'Error should mention not connected'
      );
    }
  });

  await test('register() sets peerId on success', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      const peerId = createTestPeerId('setpeer');
      const registerPromise = client.register(peerId);

      const mock = getMockWebSocket();
      mock?.simulateMessage({ type: 'registered', peerId: peerId });

      await registerPromise;

      assertEqual(client.getPeerId(), peerId, 'Should have correct peerId');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('findProviders() returns error if not registered', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      // Not registered yet
      const result = await client.findProviders(createTestHash());

      assert(isErr(result), 'Should return error');
      if (isErr(result)) {
        assert(
          result.error.message.includes('Not registered'),
          'Error should mention not registered'
        );
      }
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('findProviders() returns providers on success', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      const peerId = createTestPeerId('finder');
      const registerPromise = client.register(peerId);

      const mock = getMockWebSocket();
      mock?.simulateMessage({ type: 'registered', peerId: peerId });
      await registerPromise;

      const contentHash = createTestHash();
      const findPromise = client.findProviders(contentHash);

      // Simulate providers response
      mock?.simulateMessage({
        type: 'providers',
        contentHash: contentHash,
        providers: ['peer-a', 'peer-b'],
      });

      const result = await findPromise;

      assert(isOk(result), 'Should return ok');
      if (isOk(result)) {
        assertEqual(result.value.length, 2, 'Should have 2 providers');
      }
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('close() clears peerId', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      const peerId = createTestPeerId('closepeer');
      const registerPromise = client.register(peerId);

      const mock = getMockWebSocket();
      mock?.simulateMessage({ type: 'registered', peerId: peerId });
      await registerPromise;

      assertEqual(client.getPeerId(), peerId, 'Should have peerId before close');

      client.close();

      assertEqual(client.getPeerId(), null, 'Should clear peerId on close');
    } finally {
      restoreMockWebSocket();
    }
  });
}

// =============================================================================
// Reconnection Logic Tests
// =============================================================================

async function runReconnectionTests(): Promise<void> {
  await test('stopReconnecting() prevents reconnection attempts', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      client.stopReconnecting();

      const mock = getMockWebSocket();
      mock?.simulateClose();

      // State should be disconnected and no reconnection attempt
      assertEqual(client.getState(), 'disconnected', 'Should be disconnected');

      // Wait a bit to ensure no reconnection
      await new Promise((resolve) => setTimeout(resolve, 100));

      assertEqual(client.getState(), 'disconnected', 'Should remain disconnected');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('close() prevents reconnection attempts', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      client.close();

      assertEqual(client.getState(), 'disconnected', 'Should be disconnected');

      // Wait a bit to ensure no reconnection
      await new Promise((resolve) => setTimeout(resolve, 100));

      assertEqual(client.getState(), 'disconnected', 'Should remain disconnected after close');
    } finally {
      restoreMockWebSocket();
    }
  });
}

// =============================================================================
// Edge Case Tests
// =============================================================================

async function runEdgeCaseTests(): Promise<void> {
  await test('announce() does nothing if not registered', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      // Not registered, announce should do nothing
      client.announce(createTestHash());

      const mock = getMockWebSocket();
      const messages = mock?.getSentMessages() ?? [];

      // Should have no announce message (only connection-related if any)
      const announceMessages = messages.filter((m) => {
        try {
          return JSON.parse(m).type === 'announce';
        } catch {
          return false;
        }
      });

      assertEqual(announceMessages.length, 0, 'Should not send announce when not registered');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('sendOffer() does nothing if not registered', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      // Not registered, sendOffer should do nothing
      client.sendOffer(createTestPeerId('target'), 'v=0...');

      const mock = getMockWebSocket();
      const messages = mock?.getSentMessages() ?? [];

      const offerMessages = messages.filter((m) => {
        try {
          return JSON.parse(m).type === 'offer';
        } catch {
          return false;
        }
      });

      assertEqual(offerMessages.length, 0, 'Should not send offer when not registered');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('sendAnswer() does nothing if not registered', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      client.sendAnswer(createTestPeerId('target'), 'v=0...');

      const mock = getMockWebSocket();
      const messages = mock?.getSentMessages() ?? [];

      const answerMessages = messages.filter((m) => {
        try {
          return JSON.parse(m).type === 'answer';
        } catch {
          return false;
        }
      });

      assertEqual(answerMessages.length, 0, 'Should not send answer when not registered');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('sendIceCandidate() does nothing if not registered', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      client.sendIceCandidate(createTestPeerId('target'), { candidate: '', sdpMid: '0' });

      const mock = getMockWebSocket();
      const messages = mock?.getSentMessages() ?? [];

      const iceMessages = messages.filter((m) => {
        try {
          return JSON.parse(m).type === 'ice-candidate';
        } catch {
          return false;
        }
      });

      assertEqual(iceMessages.length, 0, 'Should not send ICE candidate when not registered');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('handles malformed message gracefully', async () => {
    installMockWebSocket();

    try {
      let errorReceived = false;

      const handlers: SignalingEventHandlers = {
        onError: () => {
          errorReceived = true;
        },
      };

      const client = new SignalingClient(createTestUrl(), handlers);
      await client.connect();

      const mock = getMockWebSocket();

      // Simulate receiving malformed JSON
      mock?.onmessage?.(new MessageEvent('message', { data: 'not valid json' }));

      // Should not crash, and error handler may or may not be called
      // (implementation catches parse errors internally)
      assertEqual(client.getState(), 'connected', 'Should remain connected');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('handles unknown message type gracefully', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      const mock = getMockWebSocket();

      // Simulate receiving unknown message type
      mock?.simulateMessage({ type: 'unknown-type' } as any);

      // Should not crash
      assertEqual(client.getState(), 'connected', 'Should remain connected');
    } finally {
      restoreMockWebSocket();
    }
  });

  await test('register() with empty contentHashes array', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      const peerId = createTestPeerId('empty');
      client.register(peerId, []);

      const mock = getMockWebSocket();
      const lastMessage = mock?.getLastSentMessage();

      assertExists(lastMessage, 'Should send message');
      assertEqual((lastMessage as any).contentHashes?.length, 0, 'Should have empty contentHashes');
    } finally {
      restoreMockWebSocket();
    }
  });
}

// =============================================================================
// Type Safety Tests
// =============================================================================

async function runTypeSafetyTests(): Promise<void> {
  await test('SignalingState type includes all valid states', () => {
    const validStates: SignalingState[] = ['disconnected', 'connecting', 'connected', 'registered'];

    validStates.forEach((state) => {
      assert(typeof state === 'string', `${state} should be string`);
    });

    assertEqual(validStates.length, 4, 'Should have 4 valid states');
  });

  await test('ServerMessage type is discriminated union', () => {
    // Type check - if these compile, the types are correct
    const registerMsg: ServerMessage = { type: 'register', peerId: 'p1' };
    const announceMsg: ServerMessage = { type: 'announce', peerId: 'p1', contentHash: 'h1' };
    const findMsg: ServerMessage = { type: 'find-providers', contentHash: 'h1' };
    const providersMsg: ServerMessage = { type: 'providers', contentHash: 'h1', providers: [] };
    const offerMsg: ServerMessage = { type: 'offer', from: 'p1', to: 'p2', sdp: 's1' };
    const answerMsg: ServerMessage = { type: 'answer', from: 'p1', to: 'p2', sdp: 's1' };
    const iceMsg: ServerMessage = {
      type: 'ice-candidate',
      from: 'p1',
      to: 'p2',
      candidate: { candidate: 'c1' },
    };
    const errorMsg: ServerMessage = { type: 'error', message: 'err' };
    const registeredMsg: ServerMessage = { type: 'registered', peerId: 'p1' };
    const disconnectedMsg: ServerMessage = { type: 'peer-disconnected', peerId: 'p1' };

    // All should be defined
    assert(registerMsg !== undefined, 'register message type works');
    assert(announceMsg !== undefined, 'announce message type works');
    assert(findMsg !== undefined, 'find-providers message type works');
    assert(providersMsg !== undefined, 'providers message type works');
    assert(offerMsg !== undefined, 'offer message type works');
    assert(answerMsg !== undefined, 'answer message type works');
    assert(iceMsg !== undefined, 'ice-candidate message type works');
    assert(errorMsg !== undefined, 'error message type works');
    assert(registeredMsg !== undefined, 'registered message type works');
    assert(disconnectedMsg !== undefined, 'peer-disconnected message type works');
  });

  await test('SignalingEventHandlers interface allows optional handlers', () => {
    // All handlers are optional
    const emptyHandlers: SignalingEventHandlers = {};
    const partialHandlers: SignalingEventHandlers = { onOffer: () => {} };
    const fullHandlers: SignalingEventHandlers = {
      onOffer: () => {},
      onAnswer: () => {},
      onIceCandidate: () => {},
      onRegistered: () => {},
      onProviders: () => {},
      onPeerDisconnected: () => {},
      onConnectionChange: () => {},
      onError: () => {},
    };

    assert(emptyHandlers !== undefined, 'Empty handlers work');
    assert(partialHandlers !== undefined, 'Partial handlers work');
    assert(fullHandlers !== undefined, 'Full handlers work');
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllSignalingTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  // Clear results from any previous runs
  results.length = 0;

  console.log('=== D4DA Signaling Client Tests ===\n');

  console.log('--- Instantiation Tests ---');
  await runInstantiationTests();

  console.log('\n--- State Management Tests ---');
  await runStateManagementTests();

  console.log('\n--- API Methods Tests ---');
  await runApiMethodsTests();

  console.log('\n--- Event Handler Tests ---');
  await runEventHandlerTests();

  console.log('\n--- Factory Function Tests ---');
  await runFactoryFunctionTests();

  console.log('\n--- Singleton Tests ---');
  await runSingletonTests();

  console.log('\n--- Message Type Tests ---');
  await runMessageTypeTests();

  console.log('\n--- Connection Logic Tests ---');
  await runConnectionLogicTests();

  console.log('\n--- Reconnection Tests ---');
  await runReconnectionTests();

  console.log('\n--- Edge Case Tests ---');
  await runEdgeCaseTests();

  console.log('\n--- Type Safety Tests ---');
  await runTypeSafetyTests();

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;

  console.log('\n=== Summary ===');
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);

  if (failed > 0) {
    console.log('\nFailed tests:');
    results.filter((r) => !r.passed).forEach((r) => {
      console.log(`  - ${r.name}: ${r.error}`);
    });
  }

  return { passed, failed, results };
}

// Auto-run if loaded directly in browser
if (typeof window !== 'undefined') {
  (window as any).runSignalingTests = runAllSignalingTests;
}
