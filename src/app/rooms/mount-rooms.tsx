import { render } from 'preact';
import { RoomApp } from './RoomApp';

export function mountRooms(container: HTMLElement): () => void {
  container.replaceChildren();
  render(<RoomApp />, container);
  return () => {
    render(null, container);
  };
}
