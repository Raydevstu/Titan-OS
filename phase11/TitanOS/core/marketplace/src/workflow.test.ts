import { describe, expect, it, vi } from 'vitest';
import type { TitanPackage } from '@titan/types';
import { createSignedPackage } from './signing';
import { InstallWorkflow, type InstallerPort, type WorkflowEvent } from './install-workflow';
import { manifest, pkg } from './engine.test';
import type { ValidationContext } from './validator';

const CONTEXT: ValidationContext = {
  titanVersion: '0.2.0',
  permissionCatalog: [
    'filesystem.read',
    'filesystem.write',
    'memory.read',
    'memory.write',
    'projects.read',
    'projects.write',
    'notes.read',
    'notes.write',
    'monitoring.read',
    'monitoring.write',
    'network.http',
    'network.websocket',
    'dashboard.create',
  ],
  resolvablePackageIds: [],
};

/** A fully signed, valid application package. */
async function signedPackage(overrides: Partial<TitanPackage> = {}): Promise<TitanPackage> {
  const base = pkg(overrides);
  return createSignedPackage({
    manifest: base.manifest,
    asset: base.asset,
    documentation: base.documentation,
  });
}

function makeInstaller(
  overrides: Partial<InstallerPort> = {},
): InstallerPort & { installed: string[]; uninstalled: string[] } {
  const state = { installed: [] as string[], uninstalled: [] as string[] };
  return {
    installed: state.installed,
    uninstalled: state.uninstalled,
    install: vi.fn(async (p: TitanPackage) => {
      state.installed.push(p.manifest.id);
      return { packageId: p.manifest.id };
    }),
    uninstall: vi.fn(async (packageId: string) => {
      state.uninstalled.push(packageId);
    }),
    ...overrides,
  };
}

describe('InstallWorkflow', () => {
  it('runs the full pipeline and emits every stage in order (014 section 12)', async () => {
    const installer = makeInstaller();
    const events: WorkflowEvent[] = [];
    const workflow = new InstallWorkflow({
      validationContext: CONTEXT,
      installer,
      onEvent: (event) => events.push(event),
    });

    const outcome = await workflow.run(await signedPackage());
    expect(outcome.ok).toBe(true);
    expect(outcome.stage).toBe('activated');
    expect(outcome.result).toEqual({ packageId: 'titan.clock' });
    expect(installer.installed).toEqual(['titan.clock']);
    expect(events.map((event) => event.stage)).toEqual([
      'discovered',
      'reviewed',
      'validated',
      'scanned',
      'permission-approved',
      'installing',
      'installed',
      'registered',
      'loaded',
      'activated',
    ]);
  });

  it('stops at validation when the manifest is invalid', async () => {
    const installer = makeInstaller();
    const workflow = new InstallWorkflow({ validationContext: CONTEXT, installer });
    const outcome = await workflow.run(
      await signedPackage({ manifest: manifest({ version: 'bad' }) }),
    );
    expect(outcome.ok).toBe(false);
    expect(outcome.stage).toBe('validated');
    expect(outcome.reason).toContain('validation');
    expect(installer.installed).toHaveLength(0);
    expect(outcome.validation?.ok).toBe(false);
  });

  it('stops at the security scan when the signature is corrupt', async () => {
    const installer = makeInstaller();
    const workflow = new InstallWorkflow({ validationContext: CONTEXT, installer });
    const good = await signedPackage();
    const outcome = await workflow.run({
      ...good,
      manifest: { ...good.manifest, version: '2.0.0' },
    });
    expect(outcome.ok).toBe(false);
    expect(outcome.stage).toBe('scanned');
    expect(outcome.reason).toContain('Security scanner rejected');
    expect(installer.installed).toHaveLength(0);
    expect(outcome.scan?.passed).toBe(false);
  });

  it('asks the permission approver and honors a decline (014 section 19)', async () => {
    const installer = makeInstaller();
    const approver = vi.fn(async () => false);
    const workflow = new InstallWorkflow({
      validationContext: CONTEXT,
      installer,
      permissionApprover: approver,
    });
    const outcome = await workflow.run(
      await signedPackage({ manifest: manifest({ permissions: ['memory.read'] }) }),
    );
    expect(approver).toHaveBeenCalledTimes(1);
    expect(outcome.ok).toBe(false);
    expect(outcome.stage).toBe('permission-approved');
    expect(outcome.reason).toContain('declined');
    expect(installer.installed).toHaveLength(0);
  });

  it('skips the permission dialog for permissionless packages', async () => {
    const installer = makeInstaller();
    const approver = vi.fn(async () => true);
    const workflow = new InstallWorkflow({
      validationContext: CONTEXT,
      installer,
      permissionApprover: approver,
    });
    const outcome = await workflow.run(await signedPackage());
    expect(outcome.ok).toBe(true);
    expect(approver).not.toHaveBeenCalled();
  });

  it('rolls the install back when activation fails', async () => {
    const installer = makeInstaller({
      install: vi.fn(async () => {
        throw new Error('entry module failed to load');
      }),
    });
    const workflow = new InstallWorkflow({ validationContext: CONTEXT, installer });
    const outcome = await workflow.run(await signedPackage());
    expect(outcome.ok).toBe(false);
    expect(outcome.stage).toBe('installing');
    expect(outcome.reason).toContain('rolled back');
    expect(installer.uninstalled).toEqual(['titan.clock']);
  });

  it('preflight reports validation and scan without installing', async () => {
    const installer = makeInstaller();
    const workflow = new InstallWorkflow({ validationContext: CONTEXT, installer });
    const preflight = await workflow.preflight(await signedPackage());
    expect(preflight.ok).toBe(true);
    expect(preflight.validation.ok).toBe(true);
    expect(preflight.scan.passed).toBe(true);
    expect(installer.installed).toHaveLength(0);
  });
});
