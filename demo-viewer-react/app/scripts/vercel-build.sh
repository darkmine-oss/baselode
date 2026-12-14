#!/bin/sh
set -e

# Copy demo data into public (not committed to avoid large files in git)
sh scripts/copy-demo-data.sh

# Build demo app.  The library and demo share one npm workspace (repo-root
# package.json), so Vercel's install already provides the library's
# dependencies, and the demo aliases the library source: no library build.
npm run build
