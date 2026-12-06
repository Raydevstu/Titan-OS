/**
 * json-worker - the Monaco JSON language service worker for the
 * Notepad's JSON notes (016 Phase 7: Monaco). A thin shim over the
 * monaco-editor worker script (in-project file so the bundler owns
 * the worker chunk; the monaco entry self-starts on `onmessage`).
 */
import '../../../../node_modules/monaco-editor/esm/vs/language/json/json.worker.js';
