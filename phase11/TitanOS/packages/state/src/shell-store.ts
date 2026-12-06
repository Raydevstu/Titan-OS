import { create } from 'zustand';
import type { RuntimeMode } from '@titan/types';

/** Boot stages published on the shell store (008 section 3 startup sequence). */
export const BOOT_STAGES = [
  'idle',
  'runtime',
  'logging',
  'database',
  'settings',
  'event-bus',
  'apps',
  'plugins',
  'monitoring',
  'dashboards',
  'productivity',
  'memory',
  'projects',
  'agents',
  'marketplace',
  'workspace',
  'session',
  'ready',
  'failed',
] as const;

export type BootStage = (typeof BOOT_STAGES)[number];

export interface ShellState {
  initialized: boolean;
  version: string;
  startupTime: number;
  mode: RuntimeMode;
  status: string;
  bootStage: BootStage;
  setStage: (stage: BootStage, status?: string) => void;
  markReady: (mode: RuntimeMode) => void;
  markFailed: (status: string) => void;
}

/**
 * shellStore - global runtime state (008 section 8).
 * Mirrors the ShellState interface from the Core Shell Implementation Spec.
 */
export const useShellStore = create<ShellState>()((set) => ({
  initialized: false,
  version: '0.2.0',
  startupTime: 0,
  mode: 'web',
  status: 'cold',
  bootStage: 'idle',
  setStage: (stage, status) =>
    set((state) => ({
      bootStage: stage,
      status: status ?? stage,
      startupTime: state.startupTime === 0 ? Date.now() : state.startupTime,
    })),
  markReady: (mode) =>
    set({
      initialized: true,
      bootStage: 'ready',
      status: 'ready',
      mode,
      startupTime: Date.now(),
    }),
  markFailed: (status) =>
    set({
      bootStage: 'failed',
      status,
      initialized: false,
    }),
}));
