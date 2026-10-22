#!/bin/bash
set -euo pipefail

# Task merges can update pnpm-workspace.yaml catalogs before the lockfile.
# Reconcile the lockfile non-interactively instead of failing on frozen mode.
pnpm install --no-frozen-lockfile
pnpm --filter @workspace/db run push
