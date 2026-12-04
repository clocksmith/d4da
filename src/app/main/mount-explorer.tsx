import { render } from 'preact';
import { MainApp } from './MainApp';

export function mountExplorer(container: HTMLElement): () => void {
  render(<MainApp />, container);
  return () => {
    render(null, container);
  };
}
