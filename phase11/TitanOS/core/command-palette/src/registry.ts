import type { CommandCategory, CommandContext, TitanCommand } from '@titan/types';

export interface ScoredCommand {
  readonly command: TitanCommand;
  readonly score: number;
}

/**
 * CommandRegistry - the command system behind the command palette
 * (002-Core-Shell-Spec section 13). Tracks usage so palette results rank
 * frequently used commands first, and publishes COMMAND_EXECUTED through
 * an injected emitter.
 */
export class CommandRegistry {
  private readonly commands = new Map<string, TitanCommand>();
  private readonly usage = new Map<string, { count: number; lastUsedAt: number }>();
  private readonly emitters: Array<(type: string, payload: Record<string, unknown>) => void> = [];

  register(command: TitanCommand): void {
    if (this.commands.has(command.id)) {
      throw new Error(`Command already registered: ${command.id}`);
    }
    this.validate(command);
    this.commands.set(command.id, command);
  }

  unregister(commandId: string): void {
    this.commands.delete(commandId);
    this.usage.delete(commandId);
  }

  onExecution(emitter: (type: string, payload: Record<string, unknown>) => void): void {
    this.emitters.push(emitter);
  }

  list(category?: CommandCategory): readonly TitanCommand[] {
    const all = [...this.commands.values()];
    return category ? all.filter((command) => command.category === category) : all;
  }

  get(commandId: string): TitanCommand | undefined {
    return this.commands.get(commandId);
  }

  has(commandId: string): boolean {
    return this.commands.has(commandId);
  }

  /** Score commands against the palette query (starts-with > contains > keywords). */
  search(query: string, limit = 50): readonly ScoredCommand[] {
    const text = query.trim().toLowerCase();
    if (text.length === 0) {
      const ranked = this.byUsage([...this.commands.values()]);
      return ranked.slice(0, limit).map((command) => ({ command, score: 1 }));
    }
    const scored: ScoredCommand[] = [];
    for (const command of this.commands.values()) {
      const title = command.title.toLowerCase();
      let score = 0;
      if (title.startsWith(text)) score = 100;
      else if (title.includes(text)) score = 70;
      else if (command.keywords.some((keyword) => keyword.toLowerCase().includes(text))) score = 50;
      else if (isSubsequence(text, title)) score = 25;
      if (score > 0) {
        const usage = this.usage.get(command.id);
        const usageBonus = usage ? Math.min(20, usage.count * 2) : 0;
        scored.push({ command, score: score + usageBonus });
      }
    }
    return scored.sort((a, b) => b.score - a.score || a.command.title.localeCompare(b.command.title)).slice(0, limit);
  }

  /** Execute by id, recording usage for ranking. */
  execute(commandId: string, context: CommandContext): { ok: boolean; error?: string } {
    const command = this.commands.get(commandId);
    if (!command) return { ok: false, error: `Unknown command: ${commandId}` };
    const record = this.usage.get(commandId) ?? { count: 0, lastUsedAt: 0 };
    this.usage.set(commandId, { count: record.count + 1, lastUsedAt: Date.now() });
    command.execute(context);
    for (const emitter of this.emitters) {
      emitter('COMMAND_EXECUTED', { commandId, title: command.title, source: context.source });
    }
    return { ok: true };
  }

  usageCount(commandId: string): number {
    return this.usage.get(commandId)?.count ?? 0;
  }

  clear(): void {
    this.commands.clear();
    this.usage.clear();
  }

  private validate(command: TitanCommand): void {
    if (!command.id.includes(':')) {
      throw new Error(`Command id must be namespaced (e.g. shell:toggle-sidebar): ${command.id}`);
    }
    if (command.title.length === 0) {
      throw new Error(`Command ${command.id} requires a title`);
    }
  }

  private byUsage(commands: readonly TitanCommand[]): readonly TitanCommand[] {
    return [...commands].sort((a, b) => this.usageCount(b.id) - this.usageCount(a.id));
  }
}

function isSubsequence(needle: string, haystack: string): boolean {
  let index = 0;
  for (const char of haystack) {
    if (char === needle[index]) index += 1;
    if (index === needle.length) return true;
  }
  return needle.length === 0;
}
