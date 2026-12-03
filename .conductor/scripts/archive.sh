#!/usr/bin/env bash
# Light cleanup of gitignored build/test artifacts before the workspace is archived.
set -euo pipefail

rm -rf test/fixtures/sites/demo/dist test/fixtures/sites/demo/.astro coverage
