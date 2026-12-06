/** Command palette categories (002-Core-Shell-Spec section 13). */
export type CommandCategory =
  | 'app'
  | 'workspace'
  | 'shell'
  | 'layout'
  | 'view'
  | 'plugin'
  | 'system';

/** Context handed to command executors. */
export interface CommandContext {
  readonly source: 'command-palette' | 'global-search' | 'keyboard' | 'ui';
}

/** Command contract registered with the command registry (002 section 13). */
export interface TitanCommand {
  readonly id: string;
  readonly title: string;
  readonly category: CommandCategory;
  readonly icon: string;
  readonly keywords: readonly string[];
  readonly execute: (context: CommandContext) => void;
}
