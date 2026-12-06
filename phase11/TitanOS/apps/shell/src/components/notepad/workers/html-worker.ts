/**
 * html-worker - the Monaco HTML language service worker for the
 * Notepad's HTML notes (016 Phase 7: Monaco). A thin shim over the
 * monaco-editor worker script (in-project file so the bundler owns
 * the worker chunk; the monaco entry self-starts on `onmessage`).
 */
import '../../../../node_modules/monaco-editor/esm/vs/language/html/html.worker.js';
