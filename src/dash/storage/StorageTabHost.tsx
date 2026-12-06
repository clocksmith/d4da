/**
 * Places the Storage tab inside the Preact dashboard while the other tabs are still Preact.
 * It mounts the tab once and forwards each refresh tick; it never re-renders the tab's DOM.
 * Delete this file when the dashboard shell itself is ported.
 */
import { useEffect, useRef } from 'preact/hooks';
import { getDatabaseService } from '../../lib/db-singleton';
import { getPersistentReceiptStorage } from '../../network/persistent-receipts';
import { mountStorageTab, type StorageServices, type StorageTabHandle } from './StorageTab';

function downloadJson(data: unknown, filename: string): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function browserStorageServices(): StorageServices {
  return {
    receipts: getPersistentReceiptStorage(),
    stats: () => getDatabaseService(),
    now: () => Date.now(),
    download: downloadJson,
  };
}

export function StorageTabHost({ refreshKey }: { refreshKey: number }) {
  const container = useRef<HTMLDivElement>(null);
  const handle = useRef<StorageTabHandle | null>(null);

  useEffect(() => {
    if (!container.current) return;
    const mounted = mountStorageTab(container.current, browserStorageServices());
    handle.current = mounted;
    return () => {
      handle.current = null;
      mounted.unmount();
    };
  }, []);

  useEffect(() => {
    handle.current?.refresh();
  }, [refreshKey]);

  return <div ref={container} />;
}
