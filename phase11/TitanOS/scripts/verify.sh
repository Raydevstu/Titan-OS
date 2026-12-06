#!/usr/bin/env bash
# TitanOS verification gate (Phase 0 acceptance criteria from 016 roadmap)
set -euo pipefail
pnpm install
pnpm lint
pnpm typecheck
pnpm build
pnpm test
echo "TitanOS verification: ALL CHECKS PASSED"
