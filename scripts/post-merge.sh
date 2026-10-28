#!/bin/bash
set -euo pipefail

# Refuse unsafe targets before dependency reconciliation or schema tooling.
node lib/db/scripts/check-schema-push-target.mjs

# Task merges can update pnpm-workspace.yaml catalogs before the lockfile.
# Reconcile the lockfile non-interactively instead of failing on frozen mode.
pnpm install --no-frozen-lockfile
pnpm --filter @workspace/db run push
