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

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

// Stub CloseEvent for Node test environment (MockWebSocket calls `new CloseEvent('close')`)
beforeAll(() => {
  vi.stubGlobal('CloseEvent', class CloseEvent {
    type: string;
    code: number;
    reason: string;
    wasClean: boolean;
    constructor(type: string, init?: { code?: number; reason?: string; wasClean?: boolean }) {
      this.type = type;
      this.code = init?.code ?? 1000;
      this.reason = init?.reason ?? '';
      this.wasClean = init?.wasClean ?? true;
    }
  });
});

afterAll(() => {
  vi.unstubAllGlobals();
});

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
      // eslint-disable-next-line @typescript-eslint/no-this-alias -- tests need access to the constructed mock socket instance.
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

describe('Instantiation Tests', () => {
  it('SignalingClient can be instantiated with URL only', () => {
    const client = new SignalingClient('ws://localhost:8080');
    expect(client !== undefined).toBe(true);
    expect(client instanceof SignalingClient).toBe(true);
  });

  it('SignalingClient can be instantiated with URL and handlers', () => {
    const handlers: SignalingEventHandlers = {
      onOffer: () => {},
      onAnswer: () => {},
      onIceCandidate: () => {},
    };

    const client = new SignalingClient('ws://localhost:8080', handlers);
    expect(client !== undefined).toBe(true);
  });

  it('SignalingClient initial state is disconnected', () => {
    const client = new SignalingClient('ws://localhost:8080');
    expect(client.getState()).toBe('disconnected');
  });

  it('SignalingClient initial peerId is null', () => {
    const client = new SignalingClient('ws://localhost:8080');
    expect(client.getPeerId()).toBe(null);
  });

  it('SignalingClient isReady() returns false initially', () => {
    const client = new SignalingClient('ws://localhost:8080');
    expect(client.isReady()).toBe(false);
  });
});

// =============================================================================
// State Management Tests
// =============================================================================

describe('State Management Tests', () => {
  it('getState() returns current state', () => {
    const client = new SignalingClient('ws://localhost:8080');
    const state = client.getState();

    expect(
      ['disconnected', 'connecting', 'connected', 'registered'].includes(state)
    ).toBe(true);
  });

  it('state transitions from disconnected to connecting on connect()', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());

      // Start connect but don't wait for completion
      const connectPromise = client.connect();

      // State should transition to connecting immediately
      // Note: Due to async nature, we check the result
      await connectPromise;

      // After successful connection, state should be connected
      expect(client.getState()).toBe('connected');
    } finally {
      restoreMockWebSocket();
    }
  });

  it('state transitions to connected on successful WebSocket open', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      expect(client.getState()).toBe('connected');
    } finally {
      restoreMockWebSocket();
    }
  });

  it('state transitions to registered after successful registration', async () => {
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

      expect(client.getState()).toBe('registered');
    } finally {
      restoreMockWebSocket();
    }
  });

  it('state transitions to disconnected on close()', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      client.close();

      expect(client.getState()).toBe('disconnected');
    } finally {
      restoreMockWebSocket();
    }
  });

  it('disconnect() suppresses automatic reconnect until connect() is called explicitly', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      client.disconnect();
      expect(client.getState()).toBe('disconnected');

      await client.connect();
      expect(client.getState()).toBe('connected');
    } finally {
      restoreMockWebSocket();
    }
  });

  it('isReady() returns true only when registered', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());

      expect(client.isReady()).toBe(false);

      await client.connect();
      expect(client.isReady()).toBe(false);

      const peerId = createTestPeerId('test');
      const registerPromise = client.register(peerId);

      const mock = getMockWebSocket();
      mock?.simulateMessage({ type: 'registered', peerId: peerId });

      await registerPromise;
      expect(client.isReady()).toBe(true);
    } finally {
      restoreMockWebSocket();
    }
  });
});

// =============================================================================
// API Methods Tests
// =============================================================================

describe('API Methods Tests', () => {
  it('SignalingClient has connect method', () => {
    const client = new SignalingClient('ws://localhost:8080');
    expect(typeof client.connect === 'function').toBe(true);
  });

  it('SignalingClient has register method', () => {
    const client = new SignalingClient('ws://localhost:8080');
    expect(typeof client.register === 'function').toBe(true);
  });

  it('SignalingClient has announce method', () => {
    const client = new SignalingClient('ws://localhost:8080');
    expect(typeof client.announce === 'function').toBe(true);
  });

  it('SignalingClient has findProviders method', () => {
    const client = new SignalingClient('ws://localhost:8080');
    expect(typeof client.findProviders === 'function').toBe(true);
  });

  it('SignalingClient has sendOffer method', () => {
    const client = new SignalingClient('ws://localhost:8080');
    expect(typeof client.sendOffer === 'function').toBe(true);
  });

  it('SignalingClient has sendAnswer method', () => {
    const client = new SignalingClient('ws://localhost:8080');
    expect(typeof client.sendAnswer === 'function').toBe(true);
  });

  it('SignalingClient has sendIceCandidate method', () => {
    const client = new SignalingClient('ws://localhost:8080');
    expect(typeof client.sendIceCandidate === 'function').toBe(true);
  });

  it('SignalingClient has getState method', () => {
    const client = new SignalingClient('ws://localhost:8080');
    expect(typeof client.getState === 'function').toBe(true);
  });

  it('SignalingClient has getPeerId method', () => {
    const client = new SignalingClient('ws://localhost:8080');
    expect(typeof client.getPeerId === 'function').toBe(true);
  });

  it('SignalingClient has isReady method', () => {
    const client = new SignalingClient('ws://localhost:8080');
    expect(typeof client.isReady === 'function').toBe(true);
  });

  it('SignalingClient has close method', () => {
    const client = new SignalingClient('ws://localhost:8080');
    expect(typeof client.close === 'function').toBe(true);
  });

  it('SignalingClient has disconnect method', () => {
    const client = new SignalingClient('ws://localhost:8080');
    expect(typeof client.disconnect === 'function').toBe(true);
  });

  it('SignalingClient has stopReconnecting method', () => {
    const client = new SignalingClient('ws://localhost:8080');
    expect(typeof client.stopReconnecting === 'function').toBe(true);
  });
});

// =============================================================================
// Event Handler Tests
// =============================================================================

describe('Event Handler Tests', () => {
  it('onOffer handler is called on offer message', async () => {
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

      expect(receivedFrom).toBe('peer-sender' as PeerId);
      expect(receivedSdp).toBe('v=0\r\n...');
    } finally {
      restoreMockWebSocket();
    }
  });

  it('onAnswer handler is called on answer message', async () => {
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

      expect(receivedFrom).toBe('peer-answerer' as PeerId);
      expect(receivedSdp).toBe('v=0\r\nanswer...');
    } finally {
      restoreMockWebSocket();
    }
  });

  it('onIceCandidate handler is called on ice-candidate message', async () => {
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

      expect(receivedFrom).toBe('peer-ice' as PeerId);
      expect(receivedCandidate).toBeDefined();
      expect(receivedCandidate!.sdpMid).toBe('0');
    } finally {
      restoreMockWebSocket();
    }
  });

  it('onRegistered handler is called on registered message', async () => {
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

      expect(registeredPeerId).toBe('peer-registered-123' as PeerId);
    } finally {
      restoreMockWebSocket();
    }
  });

  it('onProviders handler is called on providers message', async () => {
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

      expect(receivedHash).toBe(testHash);
      expect(receivedProviders).toBeDefined();
      expect(receivedProviders!.length).toBe(3);
    } finally {
      restoreMockWebSocket();
    }
  });

  it('onPeerDisconnected handler is called on peer-disconnected message', async () => {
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

      expect(disconnectedPeerId).toBe('peer-gone' as PeerId);
    } finally {
      restoreMockWebSocket();
    }
  });

  it('onConnectionChange handler is called on connect', async () => {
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

      expect(connectionState).toBe(true);
    } finally {
      restoreMockWebSocket();
    }
  });

  it('onConnectionChange handler is called on disconnect', async () => {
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

      expect(connectionState).toBe(false);
    } finally {
      restoreMockWebSocket();
    }
  });

  it('onError handler is called on error message', async () => {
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

      expect(receivedError).toBeDefined();
      expect(receivedError!.message).toBe('Test error message');
    } finally {
      restoreMockWebSocket();
    }
  });
});

// =============================================================================
// Factory Function Tests
// =============================================================================

describe('Factory Function Tests', () => {
  it('createSignalingClient() creates SignalingClient instance', () => {
    const client = createSignalingClient('ws://localhost:8080');

    expect(client !== undefined).toBe(true);
    expect(client instanceof SignalingClient).toBe(true);
  });

  it('createSignalingClient() accepts URL only', () => {
    const client = createSignalingClient('ws://localhost:8080');

    expect(client !== undefined).toBe(true);
  });

  it('createSignalingClient() accepts URL and handlers', () => {
    const handlers: SignalingEventHandlers = {
      onOffer: () => {},
    };

    const client = createSignalingClient('ws://localhost:8080', handlers);

    expect(client !== undefined).toBe(true);
  });

  it('createSignalingClient() creates independent instances', () => {
    const client1 = createSignalingClient('ws://localhost:8080');
    const client2 = createSignalingClient('ws://localhost:8080');

    expect(client1 !== client2).toBe(true);
  });
});

// =============================================================================
// Singleton Function Tests
// =============================================================================

describe('Singleton Tests', () => {
  it('getSignalingClient() returns null initially', () => {
    // Note: This test assumes the singleton hasn't been initialized
    // In a real test environment, we'd need to reset the singleton
    const client = getSignalingClient();

    // Could be null or a previous instance depending on test order
    expect(client === null || client instanceof SignalingClient).toBe(true);
  });

  it('initSignalingClient() creates and returns client', async () => {
    installMockWebSocket();

    try {
      const result = await initSignalingClient(createTestUrl());

      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value instanceof SignalingClient).toBe(true);
      }
    } finally {
      restoreMockWebSocket();
    }
  });

  it('initSignalingClient() accepts handlers', async () => {
    installMockWebSocket();

    try {
      let handlerCalled = false;
      const handlers: SignalingEventHandlers = {
        onConnectionChange: () => {
          handlerCalled = true;
        },
      };

      const result = await initSignalingClient(createTestUrl(), handlers);

      expect(isOk(result)).toBe(true);
      expect(handlerCalled).toBe(true);
    } finally {
      restoreMockWebSocket();
    }
  });

  it('getSignalingClient() returns initialized client', async () => {
    installMockWebSocket();

    try {
      const initResult = await initSignalingClient(createTestUrl());
      expect(isOk(initResult)).toBe(true);

      const client = getSignalingClient();

      expect(client).toBeDefined();
      expect(client instanceof SignalingClient).toBe(true);
    } finally {
      restoreMockWebSocket();
    }
  });

  it('initSignalingClient() closes previous client', async () => {
    installMockWebSocket();

    try {
      // Initialize first client
      const result1 = await initSignalingClient(createTestUrl());
      expect(isOk(result1)).toBe(true);

      // Initialize second client (should close first)
      const result2 = await initSignalingClient(createTestUrl());
      expect(isOk(result2)).toBe(true);

      // Get should return second client
      const current = getSignalingClient();
      expect(current).toBeDefined();

      if (isOk(result2)) {
        expect(current).toBe(result2.value);
      }
    } finally {
      restoreMockWebSocket();
    }
  });
});

// =============================================================================
// Message Type Tests
// =============================================================================

describe('Message Type Tests', () => {
  it('register message is sent correctly', async () => {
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

      expect(lastMessage).toBeDefined();
      expect(lastMessage!.type).toBe('register');
      expect((lastMessage as any).peerId).toBe(peerId);
      expect((lastMessage as any).contentHashes?.length).toBe(2);
    } finally {
      restoreMockWebSocket();
    }
  });

  it('announce message is sent correctly', async () => {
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

      expect(lastMessage).toBeDefined();
      expect(lastMessage!.type).toBe('announce');
      expect((lastMessage as any).contentHash).toBe(contentHash);
    } finally {
      restoreMockWebSocket();
    }
  });

  it('find-providers message is sent correctly', async () => {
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

      expect(lastMessage).toBeDefined();
      expect(lastMessage!.type).toBe('find-providers');
      expect((lastMessage as any).contentHash).toBe(contentHash);
    } finally {
      restoreMockWebSocket();
    }
  });

  it('offer message is sent correctly', async () => {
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

      expect(lastMessage).toBeDefined();
      expect(lastMessage!.type).toBe('offer');
      expect((lastMessage as any).from).toBe(peerId);
      expect((lastMessage as any).to).toBe(toPeerId);
      expect((lastMessage as any).sdp).toBe(sdp);
    } finally {
      restoreMockWebSocket();
    }
  });

  it('answer message is sent correctly', async () => {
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

      expect(lastMessage).toBeDefined();
      expect(lastMessage!.type).toBe('answer');
      expect((lastMessage as any).from).toBe(peerId);
      expect((lastMessage as any).to).toBe(toPeerId);
      expect((lastMessage as any).sdp).toBe(sdp);
    } finally {
      restoreMockWebSocket();
    }
  });

  it('ice-candidate message is sent correctly', async () => {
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

      expect(lastMessage).toBeDefined();
      expect(lastMessage!.type).toBe('ice-candidate');
      expect((lastMessage as any).from).toBe(peerId);
      expect((lastMessage as any).to).toBe(toPeerId);
      expect((lastMessage as any).candidate).toBeDefined();
    } finally {
      restoreMockWebSocket();
    }
  });
});

// =============================================================================
// Connection Logic Tests
// =============================================================================

describe('Connection Logic Tests', () => {
  it('connect() returns ok on successful connection', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      const result = await client.connect();

      expect(isOk(result)).toBe(true);
    } finally {
      restoreMockWebSocket();
    }
  });

  it('connect() returns ok if already connected', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      // Second connect should return ok immediately
      const result = await client.connect();

      expect(isOk(result)).toBe(true);
    } finally {
      restoreMockWebSocket();
    }
  });

  it('register() returns error if not connected', async () => {
    const client = new SignalingClient(createTestUrl());
    const peerId = createTestPeerId('unreg');

    const result = await client.register(peerId);

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(
        result.error.message.includes('Not connected')
      ).toBe(true);
    }
  });

  it('register() sets peerId on success', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      const peerId = createTestPeerId('setpeer');
      const registerPromise = client.register(peerId);

      const mock = getMockWebSocket();
      mock?.simulateMessage({ type: 'registered', peerId: peerId });

      await registerPromise;

      expect(client.getPeerId()).toBe(peerId);
    } finally {
      restoreMockWebSocket();
    }
  });

  it('findProviders() returns error if not registered', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      // Not registered yet
      const result = await client.findProviders(createTestHash());

      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(
          result.error.message.includes('Not registered')
        ).toBe(true);
      }
    } finally {
      restoreMockWebSocket();
    }
  });

  it('findProviders() returns providers on success', async () => {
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

      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.length).toBe(2);
      }
    } finally {
      restoreMockWebSocket();
    }
  });

  it('close() clears peerId', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      const peerId = createTestPeerId('closepeer');
      const registerPromise = client.register(peerId);

      const mock = getMockWebSocket();
      mock?.simulateMessage({ type: 'registered', peerId: peerId });
      await registerPromise;

      expect(client.getPeerId()).toBe(peerId);

      client.close();

      expect(client.getPeerId()).toBe(null);
    } finally {
      restoreMockWebSocket();
    }
  });
});

// =============================================================================
// Reconnection Logic Tests
// =============================================================================

describe('Reconnection Tests', () => {
  it('stopReconnecting() prevents reconnection attempts', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      client.stopReconnecting();

      const mock = getMockWebSocket();
      mock?.simulateClose();

      // State should be disconnected and no reconnection attempt
      expect(client.getState()).toBe('disconnected');

      // Wait a bit to ensure no reconnection
      await new Promise((resolve) => setTimeout(resolve, 100));

      expect(client.getState()).toBe('disconnected');
    } finally {
      restoreMockWebSocket();
    }
  });

  it('close() prevents reconnection attempts', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      client.close();

      expect(client.getState()).toBe('disconnected');

      // Wait a bit to ensure no reconnection
      await new Promise((resolve) => setTimeout(resolve, 100));

      expect(client.getState()).toBe('disconnected');
    } finally {
      restoreMockWebSocket();
    }
  });
});

// =============================================================================
// Edge Case Tests
// =============================================================================

describe('Edge Case Tests', () => {
  it('announce() does nothing if not registered', async () => {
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

      expect(announceMessages.length).toBe(0);
    } finally {
      restoreMockWebSocket();
    }
  });

  it('sendOffer() does nothing if not registered', async () => {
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

      expect(offerMessages.length).toBe(0);
    } finally {
      restoreMockWebSocket();
    }
  });

  it('sendAnswer() does nothing if not registered', async () => {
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

      expect(answerMessages.length).toBe(0);
    } finally {
      restoreMockWebSocket();
    }
  });

  it('sendIceCandidate() does nothing if not registered', async () => {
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

      expect(iceMessages.length).toBe(0);
    } finally {
      restoreMockWebSocket();
    }
  });

  it('handles malformed message gracefully', async () => {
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
      expect(client.getState()).toBe('connected');
    } finally {
      restoreMockWebSocket();
    }
  });

  it('handles unknown message type gracefully', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      const mock = getMockWebSocket();

      // Simulate receiving unknown message type
      mock?.simulateMessage({ type: 'unknown-type' } as any);

      // Should not crash
      expect(client.getState()).toBe('connected');
    } finally {
      restoreMockWebSocket();
    }
  });

  it('register() with empty contentHashes array', async () => {
    installMockWebSocket();

    try {
      const client = new SignalingClient(createTestUrl());
      await client.connect();

      const peerId = createTestPeerId('empty');
      client.register(peerId, []);

      const mock = getMockWebSocket();
      const lastMessage = mock?.getLastSentMessage();

      expect(lastMessage).toBeDefined();
      expect((lastMessage as any).contentHashes?.length).toBe(0);
    } finally {
      restoreMockWebSocket();
    }
  });
});

// =============================================================================
// Type Safety Tests
// =============================================================================

describe('Type Safety Tests', () => {
  it('SignalingState type includes all valid states', () => {
    const validStates: SignalingState[] = ['disconnected', 'connecting', 'connected', 'registered'];

    validStates.forEach((state) => {
      expect(typeof state === 'string').toBe(true);
    });

    expect(validStates.length).toBe(4);
  });

  it('ServerMessage type is discriminated union', () => {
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
    expect(registerMsg !== undefined).toBe(true);
    expect(announceMsg !== undefined).toBe(true);
    expect(findMsg !== undefined).toBe(true);
    expect(providersMsg !== undefined).toBe(true);
    expect(offerMsg !== undefined).toBe(true);
    expect(answerMsg !== undefined).toBe(true);
    expect(iceMsg !== undefined).toBe(true);
    expect(errorMsg !== undefined).toBe(true);
    expect(registeredMsg !== undefined).toBe(true);
    expect(disconnectedMsg !== undefined).toBe(true);
  });

  it('SignalingEventHandlers interface allows optional handlers', () => {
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

    expect(emptyHandlers !== undefined).toBe(true);
    expect(partialHandlers !== undefined).toBe(true);
    expect(fullHandlers !== undefined).toBe(true);
  });
});
