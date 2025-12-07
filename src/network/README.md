# P2P Network Layer (Phase 4)

The P2P Network layer provides decentralized peer-to-peer data transfer infrastructure for D4DA.

## Architecture

```
┌─────────────────────────────────────────────────────────┐
│                    Network Layer                        │
├─────────────────────────────────────────────────────────┤
│                                                         │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐             │
│  │   DHT    │  │ Discovery│  │ Transfer │             │
│  │(Kademlia)│  │  (Peers) │  │  (Data)  │             │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘             │
│       │             │              │                    │
│       └─────────────┴──────────────┘                    │
│                     │                                   │
│              ┌──────┴──────┐                            │
│              │   WebRTC    │                            │
│              │ (Transport) │                            │
│              └─────────────┘                            │
│                                                         │
└─────────────────────────────────────────────────────────┘
```

## Components

### 1. DHT (Kademlia)
**File:** `dht.ts`

Distributed hash table for content and peer discovery:
- Maps content hashes to peer IDs
- Announces data availability
- Finds peers that have specific content
- Maintains routing table with k-buckets
- Periodic refresh to keep DHT healthy

**Usage:**
```typescript
import { createDHT } from './network';

const dht = createDHT('my-peer-id', {
  bootstrapNodes: [{ peerId: 'peer1', multiaddr: '/ip4/...' }],
  bucketSize: 20,
});

await dht.bootstrap();
await dht.announce(contentHash, myPeerId, myAddress);
const providers = await dht.findProviders(contentHash);
```

### 2. WebRTC Connection
**File:** `webrtc.ts`

WebRTC DataChannel wrapper for peer-to-peer transport:
- Creates and manages WebRTC connections
- Handles ICE negotiation and signaling
- Sends/receives binary data
- Connection state management
- Automatic timeout and error handling

**Usage:**
```typescript
import { createConnection } from './network';

const connection = createConnection('peer-id', {
  onData: (data) => console.log('Received:', data),
  onStateChange: (state) => console.log('State:', state),
  onSignal: (msg) => signalingServer.send(msg),
});

// Initiator
await connection.createOffer();

// Responder
await connection.handleOffer(offerSdp);
await connection.handleAnswer(answerSdp);

// Send data
await connection.send(new Uint8Array([1, 2, 3]));
```

### 3. Peer Discovery
**File:** `discovery.ts`

Manages peer discovery and active peer list:
- Bootstrap node configuration
- Peer announcement and lookup
- Reputation tracking
- Automatic peer timeout
- Integration with DHT

**Usage:**
```typescript
import { createDHT, createPeerDiscovery } from './network';

const dht = createDHT('my-peer-id');
const discovery = createPeerDiscovery(dht, {
  maxPeers: 50,
  minReputation: 20,
});

await discovery.start();
await discovery.announceSelf(myPeerId, myAddress, multiaddr);

const peers = discovery.getActivePeers();
const peer = discovery.getPeer('peer-abc');
```

### 4. Data Transfer
**File:** `transfer.ts`

Manages data transfer with verification:
- Requests data by hash from peers
- Verifies hash matches received data
- Generates TransferReceipt on success
- Retries with different peers on failure
- Peer selection by reputation

**Usage:**
```typescript
import { createDataTransfer } from './network';

const transfer = createDataTransfer(discovery, {
  maxRetriesPerPeer: 3,
  maxPeerAttempts: 5,
});

const result = await transfer.requestData(contentHash, {
  feedId: 'feed-123',
  fromAddress: '0xabc...',
});

if (result.ok) {
  console.log('Data:', result.value.data);
  console.log('Receipt:', result.value.receipt);
}
```

### 5. Receipt Handling
**File:** `receipts.ts`

Proof-of-Transfer receipt management:
- Creates transfer receipts
- Signs receipts with wallet (viem)
- Verifies receipt signatures
- Stores and retrieves receipts
- Tracks settlement status

**Usage:**
```typescript
import { createTransferReceipt, signReceipt, createReceiptStorage } from './network';

// Create receipt
const receipt = createTransferReceipt({
  dataHash: hash('abc...'),
  feedId: feedId('feed-123'),
  from: address('0x1234...'),
  to: address('0x5678...'),
  sizeBytes: 1024,
});

// Sign receipt
const signedResult = await signReceipt(receipt, walletClient);

// Store receipt
const storage = createReceiptStorage();
await storage.store(signedResult.value);
```

## Types

All network types are defined in `types.ts`:
- `PeerInfo` - Peer metadata
- `DataAnnouncement` - DHT content announcement
- `DataRequest` - Request for data
- `DataResponse` - Response with data
- `DHTConfig` - DHT configuration
- `WebRTCConfig` - WebRTC configuration
- `DiscoveryConfig` - Discovery configuration

Catalog types are re-exported for convenience:
- `PeerId`, `Hash`, `Address`, `Timestamp`
- `TransferReceipt`, `FeedId`, `Signature`

## TODO: WebRTC Signaling Server

The current implementation requires a signaling server for WebRTC connection establishment. This needs to be implemented separately:

1. **Signaling Server Options:**
   - Centralized: Simple HTTP/WebSocket server
   - Decentralized: DHT-based signaling
   - Hybrid: Bootstrap with central, migrate to P2P

2. **Required Functionality:**
   - Exchange SDP offers/answers
   - Exchange ICE candidates
   - Peer presence/discovery
   - NAT traversal coordination

3. **Integration Points:**
   - `WebRTCConnection.onSignal` handler
   - Bootstrap node discovery
   - DHT signaling fallback

## Error Handling

All functions use the `Result<T, E>` type for explicit error handling:

```typescript
const result = await dht.findProviders(hash);

if (result.ok) {
  console.log('Providers:', result.value);
} else {
  console.error('Error:', result.error);
}
```

## Testing

To test the network layer:

```typescript
// 1. Setup DHT
const dht = createDHT('test-peer');
await dht.bootstrap();

// 2. Setup discovery
const discovery = createPeerDiscovery(dht);
await discovery.start();

// 3. Setup transfer
const transfer = createDataTransfer(discovery);

// 4. Test data transfer
const result = await transfer.requestData(contentHash, options);
```

## Integration with Other Layers

- **Catalog Layer:** Uses `TransferReceipt`, `FeedId`, etc.
- **UI Layer:** Will display peer status, transfer progress
- **Smart Contracts:** Receipts settle on Base L2

## Performance Considerations

1. **DHT Refresh:** Runs every 1 hour (configurable)
2. **Peer Cleanup:** Runs every 5 minutes
3. **Connection Timeout:** 30 seconds (configurable)
4. **Max Message Size:** 64KB (WebRTC DataChannel)
5. **Max Data Transfer:** 10MB (configurable)

## Security

- SHA-256 hash verification of transferred data
- Cryptographic signatures on receipts (secp256k1)
- Reputation system penalizes bad actors
- Optional peer address whitelisting (TODO)
