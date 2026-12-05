import { render } from 'preact';
import { MainApp } from './MainApp';

export function mountExplorer(container: HTMLElement): () => void {
  container.replaceChildren();
  render(<MainApp />, container);
  return () => {
    render(null, container);
  };
}
