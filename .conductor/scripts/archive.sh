#!/usr/bin/env bash
# Light cleanup of gitignored build/test artifacts before the workspace is archived.
set -euo pipefail

rm -rf astro-aeo/test/fixtures/sites/demo/dist astro-aeo/test/fixtures/sites/demo/.astro astro-aeo/coverage
