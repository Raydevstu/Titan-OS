/**
 * editor-worker - the Notepad's Monaco editor worker entry (016 Phase
 * 7: Monaco). A thin shim over the monaco-editor worker script: the
 * `?worker` import pattern requires an in-project file so Vite's
 * bundler owns the worker chunk (monaco's package exports map does not
 * resolve query-suffixed bare imports). The monaco entry self-starts
 * its RPC server on the worker's `onmessage`.
 */
import '../../../../node_modules/monaco-editor/esm/vs/editor/editor.worker.js';
