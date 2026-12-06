/**
 * @titan/core-marketplace - the Phase 11 Marketplace engine (016-MVP-
 * Implementation-Roadmap: Marketplace UI, Package Registry, Install
 * Workflow, Updates, Ratings; acceptance gate: Install External
 * Extension). Pure domain logic over the MarketplaceDataPort +
 * InstallerPort swap points; no SQL, no event bus, no React (007
 * section 2).
 */
export { canonicalJson, createSignedPackage, sha256Hex, signPackage, signedContent, verifyPackageSignature } from './signing';
export { PackageRegistry, scoreListing } from './package-registry';
export type { RegistryListener } from './package-registry';
export { RatingSystem } from './rating-system';
export { UpdateService } from './update-service';
export { InstallWorkflow } from './install-workflow';
export type { WorkflowEvent, InstallOutcome, InstallerPort, InstallWorkflowOptions } from './install-workflow';
export {
  compareSemver,
  isCompatible,
  parseSemver,
  validatePackage,
} from './validator';
export type { ValidationContext } from './validator';
export { scanPackage } from './security-scanner';
export { InMemoryMarketplaceDataPort } from './in-memory';
export { MARKETPLACE_CATALOG, catalogEntry, listingFromCatalog } from './catalog';
export type { CatalogEntry } from './catalog';
