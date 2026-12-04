import { render } from 'preact';
import { RoomApp } from './RoomApp';

export function mountRooms(container: HTMLElement): () => void {
  render(<RoomApp />, container);
  return () => {
    render(null, container);
  };
}
