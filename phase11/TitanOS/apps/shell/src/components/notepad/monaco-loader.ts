/**
 * monaco-loader - the lazy Monaco Editor bootstrap for the Notepad app
 * (016 Phase 7: Monaco). The heavy editor bundle AND its worker island
 * (monaco-workers.ts) are imported on demand so the shell boot graph
 * and the test graph never carry them; the web workers are wired
 * through `MonacoEnvironment` exactly once per process. Themes are
 * registered from the TitanOS design tokens (globals.css) so the
 * editor follows the shell light/dark mode.
 *
 * Failure policy: loadMonaco() rejects if the editor cannot be
 * acquired; MonacoEditor falls back to a plain textarea, so a broken
 * editor runtime degrades, it never bricks the Notepad.
 */
import type * as Monaco from 'monaco-editor';

/** Note formats the notepad supports (004 section 6) mapped to Monaco languages. */
const FORMAT_LANGUAGE: Readonly<Record<string, string>> = {
  TXT: 'plaintext',
  MD: 'markdown',
  JSON: 'json',
  HTML: 'html',
  YAML: 'yaml',
  XML: 'xml',
};

/** Monaco language id for a persisted note format. */
export function formatToLanguage(format: string): string {
  return FORMAT_LANGUAGE[format] ?? 'plaintext';
}

/** Theme ids registered by registerTitanThemes(). */
export type TitanMonacoTheme = 'titan-light' | 'titan-dark';

/** The Monaco theme matching the shell's current `dark` class. */
export function monacoThemeForDocument(): TitanMonacoTheme {
  return typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
    ? 'titan-dark'
    : 'titan-light';
}

let loader: Promise<typeof Monaco> | null = null;

/**
 * Load Monaco exactly once: acquire the editor module, install the
 * worker factory (the dynamically imported worker island keeps the
 * `?worker` graph out of every static import chain) and register the
 * Titan themes. Concurrent callers share the same in-flight promise.
 */
export function loadMonaco(): Promise<typeof Monaco> {
  if (!loader) {
    loader = (async () => {
      const monaco = await import('monaco-editor');
      // Workers: the mandatory editor worker plus the JSON and HTML
      // language workers backing the note formats that have them.
      const { createWorker } = await import('./monaco-workers');
      self.MonacoEnvironment = {
        getWorker(_workerId: string, label: string): Worker {
          return createWorker(label);
        },
      };
      registerTitanThemes(monaco);
      return monaco;
    })();
  }
  return loader;
}

/** Register the Titan light/dark themes from the shell design tokens. */
function registerTitanThemes(monaco: typeof Monaco): void {
  monaco.editor.defineTheme('titan-light', {
    base: 'vs',
    inherit: true,
    rules: [{ token: 'comment', foreground: '6B7280', fontStyle: 'italic' }],
    colors: {
      'editor.background': '#ffffff',
      'editor.foreground': '#040a1a',
      'editorLineNumber.foreground': '#8b93a7',
      'editorLineNumber.activeForeground': '#5048e5',
      'editor.selectionBackground': '#c7d2fe',
      'editor.lineHighlightBackground': '#f2f5fd',
      'editorCursor.foreground': '#5048e5',
      'editorIndentGuide.background': '#e5e9f2',
    },
  });
  monaco.editor.defineTheme('titan-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [{ token: 'comment', foreground: '7c8699', fontStyle: 'italic' }],
    colors: {
      'editor.background': '#101423',
      'editor.foreground': '#e9edf5',
      'editorLineNumber.foreground': '#5a6479',
      'editorLineNumber.activeForeground': '#6e78f7',
      'editor.selectionBackground': '#2d3a63',
      'editor.lineHighlightBackground': '#161b2d',
      'editorCursor.foreground': '#6e78f7',
      'editorIndentGuide.background': '#232941',
    },
  });
}
