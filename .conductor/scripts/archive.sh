#!/usr/bin/env bash
# Light cleanup of gitignored build/test artifacts before the workspace is archived.
set -euo pipefail

rm -rf astro-aeo/fixtures/sites/demo/dist astro-aeo/fixtures/sites/demo/.astro astro-aeo/coverage
