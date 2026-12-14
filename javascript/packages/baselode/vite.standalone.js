/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { defineConfig } from 'vite';
import { resolve } from 'path';
import { readFileSync } from 'fs';

// Standalone build: bundles three.js + three-viewport-gizmo.
// Excludes React, Plotly, and PapaParse (not needed for the 3D scene class).
// Output goes to dist/baselode-module.js; the build:module script copies it to
// demo-viewer-dash/assets/.
export default defineConfig({
  define: { __BASELODE_VERSION__: JSON.stringify(JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8')).version) },
  build: {
    emptyOutDir: false, // share dist/ with the main library build
    lib: {
      entry: resolve(__dirname, 'src/standalone.js'),
      formats: ['es'],
      fileName: () => 'baselode-module',
    },
    rollupOptions: {
      external: [
        'react',
        'react-dom',
        'react/jsx-runtime',
        'papaparse',
        'plotly.js-dist-min',
      ],
      treeshake: {
        // Don't preserve side-effect imports of external packages. The 3D scene class
        // doesn't rely on papaparse side effects, so omitting them keeps the bundle
        // self-contained for blob-URL and file:// usage.
        moduleSideEffects: false,
      },
      output: {
        entryFileNames: 'baselode-module.js',
        // One self-contained file: the Dash demo copies only this file, so
        // lazily loaded modules (e.g. the selection-glow OutputPass) must be
        // inlined rather than split into chunks next to it.
        inlineDynamicImports: true,
      },
    },
    sourcemap: false,
    outDir: 'dist',
  },
});
