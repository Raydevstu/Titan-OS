/**
 * monaco-workers - the Vite worker chunk island for the Monaco editor
 * (016 Phase 7: Monaco). The three in-project worker shims are
 * imported through Vite's `?worker` pattern, so the bundler emits one
 * self-contained chunk per worker (editor + the JSON and HTML language
 * services backing the note formats that have them).
 *
 * This module is imported DYNAMICALLY (and only) by monaco-loader.ts:
 * the heavy worker graph stays out of both the shell boot graph and
 * the test graph (vitest never transforms this module unless a real
 * browser session loads the editor).
 */
import editorWorker from './workers/editor-worker?worker';
import jsonWorker from './workers/json-worker?worker';
import htmlWorker from './workers/html-worker?worker';

/** Create the Monaco web worker for a language service label. */
export function createWorker(label: string): Worker {
  if (label === 'json') return new jsonWorker();
  if (label === 'html') return new htmlWorker();
  return new editorWorker();
}
