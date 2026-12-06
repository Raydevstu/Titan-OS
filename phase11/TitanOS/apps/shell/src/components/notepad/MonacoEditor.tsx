import { useEffect, useRef, useState } from 'react';
import type * as Monaco from 'monaco-editor';
import { loadMonaco, monacoThemeForDocument } from './monaco-loader';

export interface MonacoEditorProps {
  /** Current note content. */
  value: string;
  /** Monaco language id (formatToLanguage output). */
  language: string;
  /** Accessible label for the editing surface. */
  ariaLabel: string;
  /** Fires on every content change from the editor. */
  onChange: (value: string) => void;
  /** Ctrl/Cmd+S bound inside the editor (explicit File Save). */
  onSave?: () => void;
}

type LoadState = 'loading' | 'ready' | 'fallback';

/**
 * MonacoEditor - the React binding for the Notepad's editing surface
 * (016 Phase 7: Monaco). Loads Monaco lazily through monaco-loader,
 * syncs the value one-way (never resetting the cursor while typing -
 * the model is only written when the incoming value genuinely differs,
 * guarded by the last value the editor itself emitted), follows the
 * shell theme via the `dark` class and disposes the editor on unmount.
 *
 * Honest degradation: when Monaco cannot load (unsupported runtime,
 * worker failure), the component renders a styled textarea instead -
 * editing, autosave and search keep working (017: no fake fallbacks,
 * a real editing surface).
 */
export function MonacoEditor({ value, language, ariaLabel, onChange, onSave }: MonacoEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  /** Latest onChange ref so the editor listener never goes stale. */
  const onChangeRef = useRef(onChange);
  /** Latest onSave ref for the Ctrl/Cmd+S keybinding. */
  const onSaveRef = useRef<(() => void) | undefined>(undefined);
  /** The last value this editor emitted - the one-way sync guard. */
  const emittedRef = useRef<string>(value);
  const [state, setState] = useState<LoadState>('loading');

  onChangeRef.current = onChange;
  onSaveRef.current = onSave;

  useEffect(() => {
    let cancelled = false;
    let themeObserver: MutationObserver | null = null;
    let editor: Monaco.editor.IStandaloneCodeEditor | null = null;

    loadMonaco()
      .then((monaco) => {
        if (cancelled || !containerRef.current) return;
        editor = monaco.editor.create(containerRef.current, {
          value: emittedRef.current,
          language,
          theme: monacoThemeForDocument(),
          automaticLayout: true,
          fontSize: 13,
          lineHeight: 20,
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          renderLineHighlight: 'line',
          padding: { top: 10, bottom: 10 },
          scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
          overviewRulerLanes: 0,
          fixedOverflowWidgets: true,
        });
        editorRef.current = editor;
        editor.onDidChangeModelContent(() => {
          const next = editorRef.current?.getModel()?.getValue() ?? '';
          emittedRef.current = next;
          onChangeRef.current(next);
        });
        // Ctrl/Cmd+S saves immediately (016 Phase 7: File Save).
        if (onSaveRef.current) {
          editor.addCommand(
            monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS,
            () => onSaveRef.current?.(),
          );
        }
        // Follow the shell theme (the ThemeProvider toggles `dark` on
        // the document root; the loader registered both themes).
        themeObserver = new MutationObserver(() => {
          monaco.editor.setTheme(monacoThemeForDocument());
        });
        themeObserver.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['class'],
        });
        setState('ready');
      })
      .catch(() => {
        // Monaco unavailable: the textarea keeps the notepad usable.
        if (!cancelled) setState('fallback');
      });

    return () => {
      cancelled = true;
      themeObserver?.disconnect();
      editor?.dispose();
      editorRef.current = null;
    };
    // Language switches recreate the model only when the surface is
    // already mounted; the value guard below keeps the content stable.
  }, [language]);
  // One-way value sync: only write the model when the incoming value
  // differs from what the editor last emitted (external load, search
  // navigation, version restore).
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const model = editor.getModel();
    if (!model || value === emittedRef.current) return;
    editor.executeEdits('titan-sync', [
      {
        range: model.getFullModelRange(),
        text: value,
        forceMoveMarkers: true,
      },
    ]);
    editor.pushUndoStop();
    emittedRef.current = value;
  }, [value]);

  if (state === 'fallback') {
    return (
      <textarea
        data-testid="notepad-fallback-editor"
        aria-label={ariaLabel}
        value={value}
        spellCheck={false}
        onChange={(event) => {
          emittedRef.current = event.target.value;
          onChange(event.target.value);
        }}
        className="scrollbar-thin h-full w-full resize-none rounded-md border border-border bg-card p-3 font-mono text-[13px] leading-5 text-foreground outline-none focus:ring-2 focus:ring-ring"
      />
    );
  }

  return (
    <div
      ref={containerRef}
      role="group"
      aria-label={ariaLabel}
      data-testid="notepad-monaco-editor"
      data-editor-state={state}
      className="h-full w-full overflow-hidden rounded-md border border-border bg-card"
    />
  );
}
