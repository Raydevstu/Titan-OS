import { create } from 'zustand';
import type { CommandContext, TitanCommand } from '@titan/types';
import { commandService } from '../services/command-service';

export interface CommandState {
  commands: readonly TitanCommand[];
  /** Refresh the mirror from the command registry. */
  sync: (commands: readonly TitanCommand[]) => void;
  execute: (commandId: string, context: CommandContext) => { ok: boolean; error?: string };
}

/**
 * commandStore - reactive mirror of the command registry for the palette
 * (008 section 7). Executions delegate to the registry, which tracks
 * usage and publishes COMMAND_EXECUTED.
 */
export const useCommandStore = create<CommandState>()((set) => ({
  commands: [],
  sync: (commands) => set({ commands }),
  execute: (commandId, context) => commandService.execute(commandId, context),
}));
