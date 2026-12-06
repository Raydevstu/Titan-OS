import { defineConfig } from 'vitest/config';

/**
 * Workspace-level integration tests (tests/integration) - Phase 3
 * persistence acceptance runs against real database files on disk
 * (016-MVP-Implementation-Roadmap: fresh install, migration, rollback,
 * delete-and-recreate).
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/integration/**/*.test.ts'],
    coverage: { provider: 'v8' },
  },
});
