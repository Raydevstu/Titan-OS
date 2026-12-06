import { describe, expect, it } from 'vitest';
import type { PluginManifest } from '@titan/types';
import { PermissionDeniedError, ResourceLimitError } from './errors';
import { PermissionSystem } from './permissions';
import { SandboxRuntime } from './sandbox';

const manifest: PluginManifest = {
  id: 'titan.sandboxed',
  name: 'Sandboxed',
  version: '1.0.0',
  author: 'Titan Team',
  description: 'sandbox fixture',
  category: 'application',
  entry: 'src/main.tsx',
  icon: 'puzzle',
  permissions: ['notes.read'],
  dependencies: [],
  minTitanVersion: '0.2.0',
};

function runtime(limits?: { maxConnections?: number }) {
  const permissions = new PermissionSystem();
  permissions.setGrants(manifest.id, manifest.permissions);
  return {
    permissions,
    runtime: new SandboxRuntime({
      factories: {
        events: (meter) => meter,
        notes: () => ({ create: () => 'note' }),
        shell: () => ({ getVersion: () => '0.4.0' }),
      },
      modulePermissions: { notes: 'notes.read' },
      limits,
      checkPermission: (pluginId, permission) => permissions.assert(pluginId, permission),
      onPermissionDenied: (pluginId, permission) => denied.push(`${pluginId}:${permission}`),
    }),
  };
}

const denied: string[] = [];

describe('SandboxRuntime (003 sections 15, 17, 25)', () => {
  it('exposes open modules and gates permission-protected ones', () => {
    const { runtime: sandboxRuntime } = runtime();
    const sandbox = sandboxRuntime.createSandbox(manifest);
    const api = sandbox.api as Record<string, { getVersion: () => string; create: () => string }>;
    expect(api.shell!.getVersion()).toBe('0.4.0');
    // notes.read granted -> notes module resolves.
    expect(api.notes!.create()).toBe('note');
    expect(denied).toEqual([]);
  });

  it('denies gated modules without the grant and reports the denial', () => {
    const { runtime: sandboxRuntime } = runtime();
    sandboxRuntime.createSandbox(manifest).dispose();
    const sandbox = sandboxRuntime.createSandbox({
      ...manifest,
      id: 'titan.locked',
      permissions: [],
    });
    const api = sandbox.api as Record<string, unknown>;
    expect(() => api.notes).toThrowError(PermissionDeniedError);
    expect(denied).toContain('titan.locked:notes.read');
  });

  it('refuses modules that do not exist in this build', () => {
    const { runtime: sandboxRuntime } = runtime();
    const sandbox = sandboxRuntime.createSandbox(manifest);
    expect(() => (sandbox.api as Record<string, unknown>).memory).toThrowError(
      /not available in this build/,
    );
  });

  it('isolates hook failures and tracks metrics (003 section 30)', () => {
    const { runtime: sandboxRuntime } = runtime();
    const sandbox = sandboxRuntime.createSandbox(manifest);
    const ok = sandbox.runGuarded('onLoad', () => 42);
    expect(ok).toEqual({ ok: true, result: 42 });
    const boom = sandbox.runGuarded('onLoad', () => {
      throw new Error('hook exploded');
    });
    expect(boom.ok).toBe(false);
    const metrics = sandbox.metrics();
    expect(metrics.errors).toBe(1);
    expect(metrics.lastError).toBe('onLoad: hook exploded');
    expect(metrics.invocations).toBeGreaterThanOrEqual(2);
  });

  it('enforces the subscription cap (maxConnections)', () => {
    const { runtime: sandboxRuntime } = runtime({ maxConnections: 1 });
    const sandbox = sandboxRuntime.createSandbox(manifest);
    const meter = (sandbox.api as Record<string, unknown>).events as {
      trackSubscription(): void;
      releaseSubscription(): void;
    };
    expect(() => meter.trackSubscription()).not.toThrow();
    expect(() => meter.trackSubscription()).toThrowError(ResourceLimitError);
    meter.releaseSubscription();
    expect(() => meter.trackSubscription()).not.toThrow();
  });

  it('disposes owned subscriptions and seals the facade', () => {
    const { runtime: sandboxRuntime } = runtime();
    const sandbox = sandboxRuntime.createSandbox(manifest);
    const meter = (sandbox.api as Record<string, unknown>).events as {
      trackSubscription(): void;
      holdSubscription(unsubscribe: () => void): void;
      recordPublish(): void;
    };
    const released: string[] = [];
    meter.trackSubscription();
    meter.holdSubscription(() => released.push('unsubscribed'));
    meter.recordPublish();
    meter.recordPublish();
    expect(sandbox.metrics().published).toBe(2);
    sandbox.dispose();
    expect(released).toEqual(['unsubscribed']);
    expect(sandbox.disposed).toBe(true);
    expect(() => sandbox.runGuarded('onLoad', () => 1)).toThrowError(/disposed/);
    const snapshot = sandbox.snapshot(12345);
    expect(snapshot).toMatchObject({
      pluginId: manifest.id,
      capturedAt: 12345,
      published: 2,
    });
  });
});
