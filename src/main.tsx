/**
 * D4DA Main App Entry Point
 *
 * Thin entry that renders the main UI and keeps the bulk of logic in
 * `src/app/main/*` modules.
 */
import { render } from 'preact';
import { MainApp } from './app/main/MainApp';
import { lazy, Suspense } from 'preact/compat';
import { useEffect, useState } from 'preact/hooks';

const Rooms = lazy(() => import('./app/rooms/RoomApp').then(module => ({ default: module.RoomApp })));
function App() {
  const [explorer, setExplorer] = useState(location.hash === '#explorer');
  useEffect(() => {
    const change = () => setExplorer(location.hash === '#explorer');
    addEventListener('hashchange', change); return () => removeEventListener('hashchange', change);
  }, []);
  return explorer ? <MainApp /> : <Suspense fallback={<p>Opening rooms…</p>}><Rooms /></Suspense>;
}
render(<App />, document.getElementById('app')!);
