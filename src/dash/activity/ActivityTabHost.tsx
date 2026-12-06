/**
 * Places the Activity tab inside the Preact dashboard while the other tabs are still Preact.
 * It mounts the tab once and forwards each refresh tick; it never re-renders the tab's DOM.
 * Delete this file when the dashboard shell itself is ported.
 */
import { useEffect, useRef } from 'preact/hooks';
import { getDatabaseService } from '../../lib/db-singleton';
import { mountActivityTab, type ActivityServices, type ActivityTabHandle } from './ActivityTab';

export function browserActivityServices(): ActivityServices {
  return {
    stats: () => getDatabaseService(),
    peers: () => window.__D4DA_NETWORK__?.getPeers?.() ?? null,
    now: () => Date.now(),
  };
}

export function ActivityTabHost({ refreshKey }: { refreshKey: number }) {
  const container = useRef<HTMLDivElement>(null);
  const handle = useRef<ActivityTabHandle | null>(null);

  useEffect(() => {
    if (!container.current) return;
    const mounted = mountActivityTab(container.current, browserActivityServices());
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
