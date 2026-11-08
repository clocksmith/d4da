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
import { LoadingFour } from './components/RotatingFour';
import './styles/components/rotating-four.css';

const Rooms = lazy(() => import('./app/rooms/RoomApp').then(module => ({ default: module.RoomApp })));
function App() {
  const isExplorer = () => !/^#rooms(?:\/|$)/.test(location.hash);
  const [explorer, setExplorer] = useState(isExplorer);
  useEffect(() => {
    const change = () => setExplorer(isExplorer());
    addEventListener('hashchange', change); return () => removeEventListener('hashchange', change);
  }, []);
  return explorer ? <MainApp /> : <Suspense fallback={<div className="room-boot" role="status"><LoadingFour label="Opening rooms" /></div>}><Rooms /></Suspense>;
}
render(<App />, document.getElementById('app')!);
