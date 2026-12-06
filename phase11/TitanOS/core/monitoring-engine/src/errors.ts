/**
 * Monitoring engine error taxonomy (009-Monitoring-and-Observability-Engine-Spec).
 * Collectors are untrusted sources: failures are isolated to the tick and
 * never stop the sampling loop (009 section 3: real-time, low overhead).
 */

export class MonitoringError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'MonitoringError';
  }
}

/** A collector threw or returned unusable output. */
export class CollectorError extends MonitoringError {
  constructor(cause: unknown) {
    super(`Metric collection failed: ${cause instanceof Error ? cause.message : String(cause)}`, {
      cause,
    });
    this.name = 'CollectorError';
  }
}

/** A collected sample failed schema validation (009 section 22). */
export class SampleValidationError extends MonitoringError {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(`Monitoring sample validation failed: ${issues.join('; ')}`);
    this.name = 'SampleValidationError';
    this.issues = issues;
  }
}
