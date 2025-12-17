/**
 * D4DA Main App Entry Point
 *
 * Thin entry that renders the main UI and keeps the bulk of logic in
 * `src/app/main/*` modules.
 */
import { render } from 'preact';
import { MainApp } from './app/main/MainApp';

render(<MainApp />, document.getElementById('app')!);

