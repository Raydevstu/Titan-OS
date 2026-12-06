import type {
  SecurityFinding,
  SecurityScanReport,
  TitanAgentAsset,
  TitanConnectorAsset,
  TitanPackage,
  TitanThemeAsset,
} from '@titan/types';
import { verifyPackageSignature } from './signing';

/**
 * SecurityScanner - static analysis over a .titanpkg before
 * publication and before installation (014 section 18).
 *
 * Checks: manifest permission surface, digital signature integrity,
 * restricted API patterns in payloads, connector endpoint policies
 * and payload hygiene. A `critical` finding fails the scan and blocks
 * installation; `warning` findings surface in the permission review
 * dialog; `info` findings are advisory.
 */

/** Patterns that indicate unsafe calls inside payload content. */
const RESTRICTED_PATTERNS: ReadonlyArray<{ readonly pattern: RegExp; readonly label: string }> = [
  { pattern: /\beval\s*\(/, label: 'eval() call' },
  { pattern: /\bFunction\s*\(/, label: 'Function constructor call' },
  { pattern: /<script\b/i, label: 'inline <script> injection' },
  { pattern: /javascript:\s*[a-z]/i, label: 'javascript: URL scheme' },
  { pattern: /\bprocess\.env\b/, label: 'process environment access' },
  { pattern: /\brequire\s*\(\s*['"]child_process['"]/, label: 'child_process import' },
];

/** Endpoints the connector policy treats as internal-only. */
function isBlockedEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return true; // unparseable endpoint - rejected outright
  }
  if (url.protocol === 'file:' || url.protocol === 'data:' || url.protocol === 'javascript:') {
    return true;
  }
  const host = url.hostname.toLowerCase();
  if (host === 'localhost' || host === '0.0.0.0' || host === '[::1]' || host === '::1') {
    return true;
  }
  if (/^127\./.test(host) || /^169\.254\./.test(host) || /^10\./.test(host)) {
    return true;
  }
  if (/^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host)) {
    return true;
  }
  return false;
}

/** Scan a package envelope; never throws. */
export async function scanPackage(pkg: TitanPackage): Promise<SecurityScanReport> {
  const findings: SecurityFinding[] = [];

  // Digital signature integrity (014 sections 17-18: corrupt
  // signatures reject).
  const signatureOk = await verifyPackageSignature(pkg);
  if (!signatureOk) {
    findings.push({
      severity: 'critical',
      rule: 'signature/verify',
      message:
        'Package signature does not match its content - the package was modified after publication',
    });
  }

  // Unknown / overly broad permission surface (014 section 18:
  // restricted APIs reject).
  for (const permission of pkg.manifest.permissions) {
    if (permission === 'filesystem.write') {
      findings.push({
        severity: 'warning',
        rule: 'permission/surface',
        message: 'filesystem.write grants persistent storage access - review the publisher',
      });
    }
    if (permission === 'network.websocket') {
      findings.push({
        severity: 'warning',
        rule: 'permission/surface',
        message: 'network.websocket opens an outbound socket - review the endpoints',
      });
    }
  }

  // Restricted API patterns inside any payload text (theme token
  // values, agent prompts, connector docs).
  const payload = collectPayloadText(pkg);
  for (const { pattern, label } of RESTRICTED_PATTERNS) {
    if (pattern.test(payload)) {
      findings.push({
        severity: 'critical',
        rule: 'static/restricted-call',
        message: `Unsafe call pattern detected in package payload: ${label}`,
      });
    }
  }

  // Payload hygiene: theme token values must be plain CSS values.
  const theme = themeAssetOf(pkg);
  if (theme) {
    for (const [token, value] of Object.entries(theme.tokens)) {
      if (/[;{}]|url\(|@import/i.test(value)) {
        findings.push({
          severity: 'critical',
          rule: 'theme/injection',
          message: `Theme token "${token}" contains CSS-injectable content and was rejected`,
        });
      }
    }
  }

  // Connector endpoint policy (014 section 30).
  const connector = connectorAssetOf(pkg);
  if (connector) {
    for (const endpoint of connector.endpoints) {
      if (isBlockedEndpoint(endpoint)) {
        findings.push({
          severity: 'critical',
          rule: 'connector/endpoint',
          message: `Connector endpoint "${endpoint}" targets a blocked scheme or internal address`,
        });
      }
    }
    if (!/^https:\/\//i.test(connector.endpoints[0] ?? '')) {
      findings.push({
        severity: 'warning',
        rule: 'connector/transport',
        message: 'Connector endpoints should use HTTPS',
      });
    }
  }

  // Agent prompt hygiene (014 section 28): prompts are configuration
  // text, never executable.
  const agent = agentAssetOf(pkg);
  if (agent && agent.systemPrompt.length > 3800) {
    findings.push({
      severity: 'info',
      rule: 'agent/prompt-size',
      message: 'Agent system prompt is unusually long',
    });
  }

  return { passed: findings.every((finding) => finding.severity !== 'critical'), findings };
}

/** Text the static analysis runs over. */
function collectPayloadText(pkg: TitanPackage): string {
  const parts: string[] = [pkg.documentation];
  const asset = pkg.asset;
  if (asset) {
    parts.push(JSON.stringify(asset));
  }
  return parts.join('\n');
}

/** Narrow an asset payload to its theme shape. */
function themeAssetOf(pkg: TitanPackage): TitanThemeAsset | null {
  if (pkg.manifest.category !== 'theme' || !pkg.asset) return null;
  return pkg.asset as TitanThemeAsset;
}

/** Narrow an asset payload to its connector shape. */
function connectorAssetOf(pkg: TitanPackage): TitanConnectorAsset | null {
  if (pkg.manifest.category !== 'connector' || !pkg.asset) return null;
  return pkg.asset as TitanConnectorAsset;
}

/** Narrow an asset payload to its agent shape. */
function agentAssetOf(pkg: TitanPackage): TitanAgentAsset | null {
  if (pkg.manifest.category !== 'agent' || !pkg.asset) return null;
  return pkg.asset as TitanAgentAsset;
}
