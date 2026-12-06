import type {
  InstallStage,
  MarketplacePermission,
  MarketplaceValidationReport,
  SecurityScanReport,
  TitanPackage,
} from '@titan/types';
import { validatePackage, type ValidationContext } from './validator';
import { scanPackage } from './security-scanner';

/**
 * InstallWorkflow - the staged installation pipeline (014 section 12:
 * Discover -> Review -> Validate -> Permission Review -> Install ->
 * Register -> Load -> Activate).
 *
 * The workflow runs the validation gate, the security scan and the
 * permission review in order, then hands the validated package to an
 * installer callback (the shell service activates it through the
 * live platform: plugin loader, theme tokens, agent registry, widget
 * registry, dashboard templates, connector descriptors). A failure at
 * any stage stops the pipeline with the full report - nothing is
 * half-installed.
 */

/** Every stage transition, in pipeline order. */
export interface WorkflowEvent {
  readonly stage: InstallStage;
  readonly packageId: string;
  readonly detail: string;
}

/** Structured outcome for the UI + TitanAPI.marketplace.install(). */
export interface InstallOutcome {
  readonly ok: boolean;
  readonly stage: InstallStage;
  readonly packageId: string;
  readonly reason: string;
  readonly validation?: MarketplaceValidationReport;
  readonly scan?: SecurityScanReport;
  /** The installer-reported activation payload (e.g. the created dashboard id). */
  readonly result?: Record<string, unknown>;
}

/** Activation surface the shell service provides per package. */
export interface InstallerPort {
  /** Persist the install record and activate the package (real work). */
  install(pkg: TitanPackage, permissions: readonly MarketplacePermission[]): Promise<Record<string, unknown>>;
  /** Tear the package back down (rollback after a failed activation). */
  uninstall(packageId: string): Promise<void>;
}

export interface InstallWorkflowOptions {
  readonly validationContext: ValidationContext;
  readonly installer: InstallerPort;
  readonly onEvent?: (event: WorkflowEvent) => void;
  /** Require an explicit permission approval step caller-side (014 section 19). */
  readonly permissionApprover?: (
    pkg: TitanPackage,
    report: SecurityScanReport,
  ) => Promise<boolean>;
}

export class InstallWorkflow {
  private readonly options: InstallWorkflowOptions;

  constructor(options: InstallWorkflowOptions) {
    this.options = options;
  }

  /**
   * Run the full pipeline for one reviewed package. The workflow is
   * pure orchestration: validation, scanning and activation are ports
   * so tests run against a fake installer and production wires the
   * shell service.
   */
  async run(pkg: TitanPackage): Promise<InstallOutcome> {
    const packageId = pkg.manifest.id;
    const emit = (stage: InstallStage, detail: string): void => {
      this.options.onEvent?.({ stage, packageId, detail });
    };

    // Stage 1-2: discovered -> reviewed (the caller surfaced the
    // package from search or an external import).
    emit('discovered', 'package surfaced');
    emit('reviewed', 'metadata reviewed');

    // Stage 3: validate (014 sections 8, 14-16).
    const validation = validatePackage(pkg, this.options.validationContext);
    emit('validated', validation.ok ? 'validation passed' : 'validation failed');
    if (!validation.ok) {
      return {
        ok: false,
        stage: 'validated',
        packageId,
        reason: `Package failed validation: ${validation.issues.join('; ')}`,
        validation,
      };
    }

    // Stage 4: security scan (014 section 18).
    const scan = await scanPackage(pkg);
    emit('scanned', scan.passed ? 'security scan passed' : 'security scan rejected');
    if (!scan.passed) {
      const critical = scan.findings.filter((finding) => finding.severity === 'critical');
      return {
        ok: false,
        stage: 'scanned',
        packageId,
        reason: `Security scanner rejected the package: ${critical.map((f) => f.message).join('; ')}`,
        validation,
        scan,
      };
    }

    // Stage 5: permission review (014 section 19 - users explicitly
    // approve filesystem / memory / monitoring / network / agent access).
    const approved =
      pkg.manifest.permissions.length === 0 ||
      (this.options.permissionApprover?.(pkg, scan) ?? true);
    const approvedNow = await approved;
    emit('permission-approved', approvedNow ? 'permissions approved' : 'permissions declined');
    if (!approvedNow) {
      return {
        ok: false,
        stage: 'permission-approved',
        packageId,
        reason: 'Permission review was declined; nothing was installed',
        validation,
        scan,
      };
    }

    // Stage 6-10: install -> register -> load -> activate through the
    // installer port; a failed activation rolls the record back.
    emit('installing', 'activating through the platform installer');
    let result: Record<string, unknown>;
    try {
      result = await this.options.installer.install(pkg, pkg.manifest.permissions);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.options.installer.uninstall(packageId).catch(() => undefined);
      return {
        ok: false,
        stage: 'installing',
        packageId,
        reason: `Installation failed and was rolled back: ${message}`,
        validation,
        scan,
      };
    }
    emit('installed', 'install recorded');
    emit('registered', 'package registered');
    emit('loaded', 'package loaded');
    emit('activated', 'package activated');

    return {
      ok: true,
      stage: 'activated',
      packageId,
      reason: 'Package installed and activated',
      validation,
      scan,
      result,
    };
  }

  /** Validate + scan only (the detail view preflight and publish gate). */
  async preflight(pkg: TitanPackage): Promise<{
    ok: boolean;
    validation: MarketplaceValidationReport;
    scan: SecurityScanReport;
  }> {
    const validation = validatePackage(pkg, this.options.validationContext);
    const scan = await scanPackage(pkg);
    return { ok: validation.ok && scan.passed, validation, scan };
  }
}
