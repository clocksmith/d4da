import { useEffect, useRef } from 'preact/hooks';
import type { RoomService } from '../../rooms/room';
import type { RoomState } from '../../rooms/types';
import { mountRoomReview, type RoomReviewHandle } from './RoomReview';

export function RoomReviewHost({ room, service, action, busy }: {
  room: RoomState;
  service: RoomService;
  busy: boolean;
  action: (label: string, work: (signal: AbortSignal) => Promise<void>) => Promise<void>;
}) {
  const container = useRef<HTMLDivElement>(null);
  const handle = useRef<RoomReviewHandle | null>(null);
  const latestProps = { room, service, action, busy };

  useEffect(() => {
    if (!container.current) return;
    const mounted = mountRoomReview(container.current, latestProps);
    handle.current = mounted;
    return () => {
      handle.current = null;
      mounted.unmount();
    };
  }, []);

  useEffect(() => {
    handle.current?.update({ room, service, action, busy });
  }, [room, service, action, busy]);

  return <div ref={container} />;
}
