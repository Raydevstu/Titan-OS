import { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft } from 'lucide-react';
import { Kbd, Modal } from '@titan/ui';
import { useLayoutStore } from '../../stores/layout-store';
import { useCommandStore } from '../../stores/command-store';
import { commandRegistry } from '../../services/command-service';

const CATEGORY_LABELS: Readonly<Record<string, string>> = {
  app: 'Applications',
  workspace: 'Workspace',
  shell: 'Shell',
  layout: 'Layout',
  view: 'View',
  plugin: 'Plugins',
  system: 'System',
};

/**
 * CommandPalette - CTRL+SHIFT+P command execution surface
 * (002 section 13 / 008 section 19). Fuzzy filtering, keyboard navigation,
 * usage-ranked results; executions publish COMMAND_EXECUTED.
 */
export function CommandPalette() {
  const open = useLayoutStore((state) => state.commandPaletteOpen);
  const setOpen = useLayoutStore((state) => state.setCommandPaletteOpen);
  const sync = useCommandStore((state) => state.sync);
  const execute = useCommandStore((state) => state.execute);

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    // Refresh the mirror so late-registered commands appear.
    sync(commandRegistry.list());
    setQuery('');
    setActiveIndex(0);
    inputRef.current?.focus();
  }, [open, sync]);

  const results = useMemo(() => commandRegistry.search(query, 50), [query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  function run(index: number): void {
    const entry = results[index];
    if (!entry) return;
    execute(entry.command.id, { source: 'command-palette' });
    setOpen(false);
  }

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title="Command Palette"
      description="Run a command"
      className="top-[12%] max-w-xl -translate-y-0"
      contentClassName="p-0"
    >
      <div className="border-b border-border px-3 py-2.5">
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setActiveIndex((current) => Math.min(current + 1, results.length - 1));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setActiveIndex((current) => Math.max(current - 1, 0));
            } else if (event.key === 'Enter') {
              event.preventDefault();
              run(activeIndex);
            }
          }}
          placeholder="Type a command…"
          aria-label="Search commands"
          className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
        />
      </div>
      <div className="scrollbar-thin max-h-72 overflow-y-auto p-1.5">
        {results.length === 0 ? (
          <p className="px-3 py-6 text-center text-xs text-muted-foreground">
            No commands match “{query}”.
          </p>
        ) : (
          <ul role="listbox" aria-label="Commands">
            {results.map((entry, index) => (
              <li key={entry.command.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={index === activeIndex}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => run(index)}
                  className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-xs ${
                    index === activeIndex ? 'bg-accent text-accent-foreground' : 'text-foreground/85'
                  }`}
                >
                  <span className="truncate font-medium">{entry.command.title}</span>
                  <span className="ml-auto shrink-0 text-[10px] uppercase tracking-wide text-muted-foreground">
                    {CATEGORY_LABELS[entry.command.category] ?? entry.command.category}
                  </span>
                  {index === activeIndex ? <CornerDownLeft size={12} className="shrink-0 text-muted-foreground" /> : null}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex items-center gap-2 border-t border-border px-3 py-2 text-[10px] text-muted-foreground">
        <Kbd>↑</Kbd>
        <Kbd>↓</Kbd> navigate
        <Kbd>Enter</Kbd> run
        <Kbd>Esc</Kbd> close
        <span className="ml-auto">{results.length} commands</span>
      </div>
    </Modal>
  );
}
