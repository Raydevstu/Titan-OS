import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TitanCommand } from '@titan/types';
import { CommandRegistry } from './registry';

function command(id: string, title: string, keywords: string[] = []): TitanCommand {
  return {
    id,
    title,
    category: 'shell',
    icon: 'command',
    keywords,
    execute: vi.fn(),
  };
}

describe('CommandRegistry', () => {
  let registry: CommandRegistry;

  beforeEach(() => {
    registry = new CommandRegistry();
  });

  it('registers, lists and resolves commands', () => {
    const openApp = command('app:open-welcome', 'Open Welcome', ['home']);
    registry.register(openApp);
    expect(registry.get('app:open-welcome')).toBe(openApp);
    expect(registry.list()).toHaveLength(1);
    expect(registry.list('view')).toHaveLength(0);
  });

  it('requires namespaced ids and unique registration', () => {
    expect(() => registry.register(command('bad-id', 'Bad'))).toThrow(/namespaced/);
    registry.register(command('shell:a', 'A'));
    expect(() => registry.register(command('shell:a', 'A'))).toThrow(/already registered/);
  });

  it('scores searches: prefix beats contains beats keywords', () => {
    registry.register(command('shell:toggle-sidebar', 'Toggle Sidebar', ['panel']));
    registry.register(command('shell:sidebar-left', 'Sidebar Left', []));
    registry.register(command('shell:panel-layout', 'Panel Layout', ['sidebar', 'split']));

    const results = registry.search('sidebar');
    // prefix match ("Sidebar Left") beats contains ("Toggle Sidebar")
    // beats keyword match ("Panel Layout" via keywords)
    expect(results.map((entry) => entry.command.id)).toEqual([
      'shell:sidebar-left',
      'shell:toggle-sidebar',
      'shell:panel-layout',
    ]);
    // empty query returns usage-ordered full list
    expect(registry.search('')).toHaveLength(3);
  });

  it('executes commands, tracks usage and reports unknown ids', () => {
    const cmd = command('shell:theme-dark', 'Use Dark Theme');
    registry.register(cmd);
    const executed: Array<{ type: string; payload: Record<string, unknown> }> = [];
    registry.onExecution((type, payload) => executed.push({ type, payload }));

    const result = registry.execute('shell:theme-dark', { source: 'command-palette' });
    expect(result.ok).toBe(true);
    expect(cmd.execute).toHaveBeenCalledWith({ source: 'command-palette' });
    expect(registry.usageCount('shell:theme-dark')).toBe(1);
    expect(executed[0]?.type).toBe('COMMAND_EXECUTED');

    const missing = registry.execute('shell:ghost', { source: 'ui' });
    expect(missing.ok).toBe(false);
  });

  it('unregisters commands', () => {
    const cmd = command('shell:temp', 'Temp');
    registry.register(cmd);
    registry.unregister('shell:temp');
    expect(registry.get('shell:temp')).toBeUndefined();
    expect(registry.search('temp')).toHaveLength(0);
  });
});
