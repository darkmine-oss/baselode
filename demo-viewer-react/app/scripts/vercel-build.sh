#!/bin/sh
set -e

# Copy demo data into public (not committed to avoid large files in git)
sh scripts/copy-demo-data.sh

# Build baselode library (local file: dep must be built before the app)
(cd ../../javascript/packages/baselode && npm ci && npm run build)

# Build demo app
npm run build
