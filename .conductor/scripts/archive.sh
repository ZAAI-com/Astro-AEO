#!/usr/bin/env bash
# Light cleanup of gitignored build/test artifacts before the workspace is archived.
set -euo pipefail

rm -rf packages/astro-aeo/test/fixtures/sites/demo/dist packages/astro-aeo/test/fixtures/sites/demo/.astro packages/astro-aeo/coverage
