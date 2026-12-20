import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';
import { readFileSync } from 'fs';

export default defineConfig({
  define: { __BASELODE_VERSION__: JSON.stringify(JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8')).version) },
  plugins: [react()],
  build: {
    emptyOutDir: true,
    lib: {
      entry: {
        baselode: resolve(__dirname, 'src/index.js'),
        extent: resolve(__dirname, 'src/extent/Extent.js'),
        geophysics: resolve(__dirname, 'src/geophysics.js'),
        'tool-ui': resolve(__dirname, 'src/tool-ui/index.js'),
        'tool-ui-contracts': resolve(__dirname, 'src/tool-ui/contracts-entry.js'),
        'tool-ui-registry': resolve(__dirname, 'src/tool-ui/registry-entry.js'),
        'assistant-ui': resolve(__dirname, 'src/assistant-ui/index.jsx'),
        'tool-ui-mount': resolve(__dirname, 'src/tool-ui/mount.jsx'),
      },
      formats: ['es'],
      fileName: (_format, entryName) => `${entryName}.js`
    },
    rollupOptions: {
      external: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        '@assistant-ui/react',
        'proj4',
        'geotiff',
        'three',
        /^three\//,
        'three-viewport-gizmo',
        // Never imported (apps pass it to setBaselodeMapLibre); external so
        // the package check would see an import rather than a bundled copy.
        'maplibre-gl',
        'papaparse',
        'plotly.js-dist-min',
        'zod'
      ],
      output: {
        preserveModules: false,
        assetFileNames: 'style[extname]',
        banner: (chunk) => (
          ['tool-ui', 'tool-ui-registry', 'tool-ui-mount', 'assistant-ui'].includes(chunk.name) ? '"use client";' : ''
        )
      }
    },
    cssCodeSplit: false,
    sourcemap: true,
    outDir: 'dist'
  }
});
