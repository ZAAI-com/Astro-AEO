#!/usr/bin/env bash
# Live-preview the demo Astro site on this workspace's assigned Conductor port.
# Calls the Astro CLI directly with an absolute root: pnpm 11 forwards "--" verbatim
# (astro dev rejects it as an unknown subcommand), and Astro re-resolves a relative
# --root inside its own child process, which lands on test/fixtures/sites/demo/test/fixtures/sites/demo.
# Astro is a dependency of the astro-aeo package, so the CLI runs from that workspace member.
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$repo_root"

exec pnpm --filter astro-aeo exec astro dev \
  --root "$repo_root/packages/astro-aeo/test/fixtures/sites/demo" \
  --port "${CONDUCTOR_PORT:?CONDUCTOR_PORT is not set}"
