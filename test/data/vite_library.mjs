/* Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later */
// Shared start-up for the *_parity.mjs scripts the Python tests run.
//
// The scripts run with the JS package as their working directory. This
// starts Vite there in middleware mode, with the package's own vite.config.js
// (as Vitest does), and hands the script a loader for library modules:
//
//   await withLibraryModules(async (load) => {
//     const api = await load('/src/data/geophysicsCorrections.js');
//     ...
//   });
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

async function loadVite() {
  const require = createRequire(path.join(process.cwd(), 'package.json'));
  const metadataPath = require.resolve('vite/package.json');
  const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
  return import(pathToFileURL(path.resolve(path.dirname(metadataPath), metadata.exports['.'].import.default)));
}

export async function withLibraryModules(run) {
  const { createServer } = await loadVite();
  const server = await createServer({
    root: process.cwd(),
    appType: 'custom',
    logLevel: 'error',
    server: { middlewareMode: true, hmr: false },
  });
  try {
    return await run((id) => server.ssrLoadModule(id));
  } finally {
    await server.close();
  }
}
