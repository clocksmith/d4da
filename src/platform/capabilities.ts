/**
 * Capability detection + degradation matrix.
 * All checks are defensive so the module can be imported in SSR/unit tests.
 */

export type StorageCapability = 'opfs' | 'indexeddb' | 'memory';
export type RendererCapability = 'webgpu' | 'webgl' | 'canvas' | 'svg';
export type ComputeCapability = 'webllm' | 'cloud' | 'regex';
export type NetworkCapability = 'webrtc' | 'http';
export type DeviceTier = 'S' | 'A' | 'B' | 'C';

export interface PlatformCapabilities {
  storage: StorageCapability;
  renderer: RendererCapability;
  compute: ComputeCapability;
  network: NetworkCapability;
  deviceTier: DeviceTier;
}

export async function detectCapabilities(): Promise<PlatformCapabilities> {
  const [storage, compute] = await Promise.all([
    detectStorageCapability(),
    detectComputeCapability(),
  ]);
  const renderer = detectRendererCapability();
  const network = detectNetworkCapability();

  return {
    storage,
    renderer,
    compute,
    network,
    deviceTier: classifyDevice({ storage, renderer, compute, network }),
  };
}

async function detectStorageCapability(): Promise<StorageCapability> {
  if (typeof navigator !== 'undefined') {
    try {
      const storage: StorageManager | undefined = (navigator as any).storage;
      if (storage && typeof (storage as any).getDirectory === 'function') {
        const root = await (storage as any).getDirectory();
        if (root) {
          return 'opfs';
        }
      }
    } catch {
      // Ignore and continue to fallback checks.
    }

    if (typeof indexedDB !== 'undefined') {
      try {
        const request = indexedDB.open('d4da_capability_probe');
        await new Promise((resolve, reject) => {
          request.onerror = () => reject(request.error);
          request.onsuccess = () => resolve(undefined);
        });
        request.result.close();
        indexedDB.deleteDatabase('d4da_capability_probe');
        return 'indexeddb';
      } catch {
        // fallthrough
      }
    }
  }

  return 'memory';
}

function detectRendererCapability(): RendererCapability {
  if (typeof navigator !== 'undefined' && 'gpu' in navigator) {
    return 'webgpu';
  }

  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    if (canvas.getContext('webgl2') || canvas.getContext('webgl')) {
      return 'webgl';
    }
    if (canvas.getContext('2d')) {
      return 'canvas';
    }
  }

  return 'svg';
}

async function detectComputeCapability(): Promise<ComputeCapability> {
  if (typeof window === 'undefined') {
    return 'regex';
  }

  const hasSharedArray = typeof SharedArrayBuffer !== 'undefined';
  const hasGPU = 'gpu' in navigator;
  const deviceMemory = (navigator as any).deviceMemory as number | undefined;

  if (hasSharedArray && hasGPU && (!deviceMemory || deviceMemory >= 4)) {
    return 'webllm';
  }

  if (navigator.onLine) {
    return 'cloud';
  }

  return 'regex';
}

function detectNetworkCapability(): NetworkCapability {
  if (typeof window !== 'undefined' && typeof RTCPeerConnection !== 'undefined') {
    return 'webrtc';
  }
  return 'http';
}

function classifyDevice(cap: {
  storage: StorageCapability;
  renderer: RendererCapability;
  compute: ComputeCapability;
  network: NetworkCapability;
}): DeviceTier {
  if (cap.storage === 'opfs' && cap.renderer === 'webgpu' && cap.compute === 'webllm') {
    return 'S';
  }
  if (cap.storage !== 'memory' && (cap.renderer === 'webgl' || cap.renderer === 'canvas')) {
    return 'A';
  }
  if (cap.storage === 'indexeddb' || cap.compute === 'cloud') {
    return 'B';
  }
  return 'C';
}
