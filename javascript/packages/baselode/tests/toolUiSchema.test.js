/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { describe, expect, it } from 'vitest';

import {
  SerializableBaselode3DSceneSchema,
  safeParseSerializableBaselode3DScene,
  safeParseSerializableBaselodeGeophysicsRaster,
  safeParseSerializableBaselodeStripLog,
} from '../src/tool-ui/schema.js';

describe('Tool UI serializable schemas', () => {
  it('parses a geophysics raster viewer payload', () => {
    const parsed = safeParseSerializableBaselodeGeophysicsRaster({
      id: 'magnetics-1',
      title: 'TMI magnetics',
      raster: {
        data: [[[1, 2], [3, null]]],
        transform: [10, 0, 500000, 0, -10, 7000000],
        crs: 'EPSG:28351',
        bandNames: ['tmi'],
      },
      palette: 'magnetic',
      clipRange: [1, 3],
      hillshade: { enabled: true, azimuth: 315, altitude: 45, strength: 0.7 },
    });
    expect(parsed).not.toBeNull();
    expect(parsed.raster.data[0][1][1]).toBeNull();
  });

  it('parses geophysics stretches, units and vertical exaggeration', () => {
    const base = { id: 'tmi', raster: { data: [[[1, 2]]] } };
    for (const stretch of [
      { mode: 'relative', low: 1, high: 99 },
      { mode: 'absolute', min: -100, max: 300 },
      { mode: 'equalize' },
    ]) {
      expect(safeParseSerializableBaselodeGeophysicsRaster({ ...base, stretch })).not.toBeNull();
    }
    const parsed = safeParseSerializableBaselodeGeophysicsRaster({
      ...base,
      units: 'nT',
      palette: 'turbo',
      reversePalette: true,
      hillshade: { enabled: true, zFactor: 'auto' },
    });
    expect(parsed.units).toBe('nT');
    expect(safeParseSerializableBaselodeGeophysicsRaster({ ...base, palette: 'jet' })).toBeNull();
    expect(safeParseSerializableBaselodeGeophysicsRaster({ ...base, stretch: { mode: 'absolute', min: 1 } })).toBeNull();
    expect(safeParseSerializableBaselodeGeophysicsRaster({ ...base, hillshade: { zFactor: 0 } })).toBeNull();
    expect(safeParseSerializableBaselodeGeophysicsRaster({ ...base, stretch: { mode: 'absolute', min: 5, max: 5 } })).toBeNull();
    expect(safeParseSerializableBaselodeGeophysicsRaster({ ...base, stretch: { mode: 'relative', low: 99 } })).toBeNull();
    expect(safeParseSerializableBaselodeGeophysicsRaster({ ...base, stretch: { mode: 'relative', low: 5 } })).not.toBeNull();
    expect(safeParseSerializableBaselodeGeophysicsRaster({ ...base, raster: { data: [[[1, 2], [3]]] } })).toBeNull();
    expect(safeParseSerializableBaselodeGeophysicsRaster({ ...base, raster: { data: [[[1, 2]], [[1, 2], [3, 4]]] } })).toBeNull();
    // Python's to_tool_ui_payload() sends null for an unreferenced raster.
    expect(safeParseSerializableBaselodeGeophysicsRaster({
      ...base, raster: { data: [[[1, 2]]], transform: null, nodata: null },
    })).not.toBeNull();
  });

  it('parses a valid strip-log payload and applies track defaults', () => {
    const parsed = safeParseSerializableBaselodeStripLog({
      id: 'strip-log-BLDD001',
      hole: {
        id: 'BLDD001',
        points: [
          { from: 0, to: 12, au_ppm: 0.11, lithology: 'SAP' },
          { from: 12, to: 24, au_ppm: 0.35, lithology: 'BAS' },
        ],
        metadata: {
          project: 'demo',
          isPublic: true,
          note: null,
        },
      },
      tracks: [
        { property: 'au_ppm' },
      ],
      depthRange: [0, 24],
    });

    expect(parsed).not.toBeNull();
    expect(parsed.tracks[0].displayType).toBe('numeric');
    expect(parsed.depthRange).toEqual([0, 24]);
  });

  it('parses optional per-property metadata on a strip-log payload', () => {
    const parsed = safeParseSerializableBaselodeStripLog({
      id: 'strip-log-BLDD001',
      hole: {
        id: 'BLDD001',
        points: [{ from: 0, to: 12, Au: 0.11, analysis_uom: 'ppm', analyte_attribute: 'Au_ppb' }],
      },
      tracks: [{ property: 'Au' }],
      propertyMeta: {
        Au: { unit: 'ppm', sourceAttribute: 'Au_ppb' },
        Ni: { unit: '%', sourceAttribute: null },
      },
      deriveMetaFromRows: true,
    });

    expect(parsed).not.toBeNull();
    expect(parsed.propertyMeta.Au).toEqual({ unit: 'ppm', sourceAttribute: 'Au_ppb' });
    expect(parsed.deriveMetaFromRows).toBe(true);
  });

  it('accepts the graded, multi-assay, and colour-by track options', () => {
    const parsed = safeParseSerializableBaselodeStripLog({
      id: 'strip-log-BLDD001',
      hole: {
        id: 'BLDD001',
        points: [{ from: 0, to: 12, au_ppm: 0.11, cu_ppm: 40, lithology: 'SAP' }],
      },
      tracks: [
        { property: 'au_ppm', chartType: 'colored-line' },
        { property: 'au_ppm', chartType: 'markers+line', colorBy: 'lithology' },
        { property: 'au_ppm', chartType: 'multi-stacked', multiProps: ['au_ppm', 'cu_ppm'] },
      ],
    });

    expect(parsed).not.toBeNull();
    expect(parsed.tracks[0].chartType).toBe('colored-line');
    expect(parsed.tracks[1].colorBy).toBe('lithology');
    expect(parsed.tracks[2].multiProps).toEqual(['au_ppm', 'cu_ppm']);
  });

  it('rejects invalid strip-log payloads', () => {
    expect(safeParseSerializableBaselodeStripLog({
      id: 'strip-log-BLDD001',
      hole: { id: 'BLDD001', points: [] },
      tracks: [],
    })).toBeNull();

    expect(safeParseSerializableBaselodeStripLog({
      id: 'strip-log-BLDD001',
      hole: { id: 'BLDD001', points: [] },
      tracks: [{ property: 'au_ppm' }],
      height: 1201,
    })).toBeNull();
  });

  it('parses a valid 3D scene payload with optional nested objects', () => {
    const parsed = safeParseSerializableBaselode3DScene({
      id: 'scene-BLDD001',
      height: 720,
      background: 'black',
      controlMode: 'fly',
      drillholes: {
        holes: [{ id: 'BLDD001', points: [{ x: 0, y: 0, z: 0, md: 0 }] }],
        options: {
          selectedAssayVariable: 'au_ppm',
          assayIntervalsByHole: { BLDD001: [{ from: 0, to: 2, value: 1.2 }] },
        },
      },
      blocks: {
        data: [{ x: 0, y: 0, z: 0, au_ppm: 1.2 }],
        selectedProperty: 'au_ppm',
      },
      rasterOverlays: [{
        source: { type: 'url', url: 'https://cdn.example.test/magnetics.png' },
        bounds: { minX: 0, minY: 0, maxX: 10, maxY: 10 },
        opacity: 0.6,
      }],
      camera: {
        fitToBounds: true,
        focusPadding: 1.4,
      },
    });

    expect(parsed).not.toBeNull();
    expect(parsed.background).toBe('black');
    expect(parsed.drillholes.holes).toHaveLength(1);
    expect(parsed.blocks.selectedProperty).toBe('au_ppm');
  });

  it('rejects invalid 3D scene payloads', () => {
    expect(safeParseSerializableBaselode3DScene({
      id: 'scene-BLDD001',
      height: 1401,
    })).toBeNull();

    expect(safeParseSerializableBaselode3DScene({
      id: 'scene-BLDD001',
      rasterOverlays: [{
        source: { type: 'file', url: 'magnetics.png' },
        bounds: { minX: 0, minY: 0, maxX: 10, maxY: 10 },
      }],
    })).toBeNull();
  });

  describe('typed 3D scene layers', () => {
    const HOLE = { id: 'H1', points: [{ x: 0, y: 0, z: 0, md: 0, au: 1 }, { x: 0, y: 0, z: -50, md: 50 }] };
    const issues = (scene) => {
      const result = SerializableBaselode3DSceneSchema.safeParse({ id: 's', ...scene });
      return result.success ? [] : result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
    };

    it('accepts every layer and keeps keys it does not name', () => {
      const scene = {
        drillholes: {
          holes: [HOLE],
          options: {
            selectedAssayVariable: 'lith',
            isCategoricalVariable: true,
            assayIntervalsByHole: { h1: [{ from: 0, to: 10, value: 'BIF' }, { from: 10, to: 20, value: null }, { from: 20, to: 30 }] },
            categoryColorMap: { BIF: '#c0392b' },
            scaleMode: 'linear',
            futureOption: 1,
          },
        },
        stripLogs: [{ holeId: 'H1', depths: [0, 25, 50], values: [0.1, null, 0.2], options: { panelWidth: 4, color: 'red' } }],
        structuralDiscs: {
          structures: [
            { hole_id: 'h1', depth: 10, dip: 45, azimuth: 90, structure_type: 'joint', comments: 'open', logged_by: 'TV' },
            { hole_id: 'H1', mid: 20, dip: null, azimuth: null, alpha: 40, beta: null },
          ],
          options: { radius: 3, opacity: 0.5, colorMap: { joint: '#3498db' }, betaHandedness: -1 },
        },
        blocks: {
          data: [{ x: 0, y: 0, z: 0, dx: 10, dy: 10, dz: 5, au: 'NA' }],
          selectedProperty: 'au',
          stats: { type: 'numeric', min: null, max: null },
          options: { autoCenter: false, offset: { z: -100 } },
        },
        rasterOverlays: [{ source: { type: 'url', url: 'tmi.png' }, bounds: { x: 0, y: 0, width: 100, height: 50 }, opacity: 0.6 }],
        camera: { viewState: { camera: { x: 1, y: 2, z: 3 }, target: { x: 0, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 } } },
      };
      expect(issues(scene)).toEqual([]);
      const parsed = safeParseSerializableBaselode3DScene({ id: 's', ...scene });
      expect(parsed.drillholes.holes[0].points[0].au).toBe(1);
      expect(parsed.drillholes.options.futureOption).toBe(1);
      expect(parsed.structuralDiscs.structures[0].logged_by).toBe('TV');
    });

    it('names the field of each malformed layer', () => {
      expect(issues({ drillholes: { holes: [{ id: 'H1', points: [{ x: '1', y: 0, z: 0 }] }] } }))
        .toEqual(['drillholes.holes.0.points.0.x: Invalid input: expected number, received string']);
      expect(issues({ drillholes: { holes: [{ id: 'H1', points: [] }] } })[0])
        .toMatch(/^drillholes\.holes\.0\.points: /);
      expect(issues({ drillholes: { holes: [{ points: HOLE.points }] } })[0]).toMatch(/^drillholes\.holes\.0\.id: /);
      expect(issues({ drillholes: { holes: [HOLE], options: { selectedAssayVariable: 'au' } } }))
        .toEqual(['drillholes.options.assayIntervalsByHole: selectedAssayVariable needs assayIntervalsByHole.']);
      expect(issues({ drillholes: { holes: [HOLE], options: { selectedAssayVariable: 'au', assayIntervalsByHole: { H1: [{ from: 'a', to: 2, value: 1 }] } } } })[0])
        .toMatch(/^drillholes\.options\.assayIntervalsByHole\.H1\.0\.from: /);
      expect(issues({ drillholes: { holes: [HOLE] }, stripLogs: [{ holeId: 'H1', depths: [0, 1, 2], values: [1, 2] }] }))
        .toEqual(['stripLogs.0.values: depths and values must have the same length.']);
      expect(issues({ drillholes: { holes: [HOLE] }, stripLogs: [{ holeId: 'H1', depths: [0], values: [1] }] }).length).toBe(2);
      expect(issues({ drillholes: { holes: [HOLE], options: { palette: ['red', '#00f'] } } })[0])
        .toMatch(/^drillholes\.options\.palette\.0: Use a hex colour/);
      expect(issues({ drillholes: { holes: [HOLE], options: { bins: 1e9 } } })[0])
        .toMatch(/^drillholes\.options\.bins: /);
      expect(issues({ structuralDiscs: { structures: [{ hole_id: 'H1', depth: 3, dip: '45' }] } })[0])
        .toMatch(/^structuralDiscs\.structures\.0\.dip: /);
      expect(issues({ structuralDiscs: { structures: [{ depth: 3, dip: 45, azimuth: 90 }] } })[0])
        .toMatch(/^structuralDiscs\.structures\.0\.hole_id: /);
      expect(issues({ structuralDiscs: { structures: [], options: { opacity: 2 } } })[0])
        .toMatch(/^structuralDiscs\.options\.opacity: /);
      expect(issues({ blocks: { data: [{ x: 0, y: 0, dx: 1 }], selectedProperty: 'au' } })[0])
        .toMatch(/^blocks\.data\.0\.z: /);
      expect(issues({ blocks: { data: [{ x: 0, y: 0, z: 0, dx: 0 }], selectedProperty: 'au' } })[0])
        .toMatch(/^blocks\.data\.0\.dx: /);
      expect(issues({ rasterOverlays: [{ source: { type: 'url', url: 'u' }, bounds: { minX: 5, minY: 0, maxX: 1, maxY: 1 } }] }))
        .toEqual(['rasterOverlays.0.bounds: Raster bounds must have maxX > minX and maxY > minY.']);
      expect(issues({ rasterOverlays: [{ source: { type: 'url', url: 'u' }, bounds: { x: 0, y: 0 } }] })[0])
        .toMatch(/^rasterOverlays\.0\.bounds/);
      // The scene reads width and height whenever either is given.
      for (const extra of [{ width: 0 }, { height: 5 }]) {
        expect(issues({ rasterOverlays: [{ source: { type: 'url', url: 'u' }, bounds: { minX: 0, minY: 0, maxX: 10, maxY: 10, ...extra } }] })[0])
          .toMatch(/^rasterOverlays\.0\.bounds: Raster bounds with width or height/);
      }
      expect(issues({ rasterOverlays: [{ source: { type: 'url', url: 'u' }, bounds: { minX: 5, minY: 0, maxX: 1, maxY: 1, width: 4, height: 1 } }] }))
        .toEqual([]);
      expect(issues({ drillholes: { holes: [HOLE] }, stripLogs: [{ holeId: 'H1', depths: [0, 10], values: [1, null] }] }))
        .toEqual(['stripLogs.0.values: A strip log needs at least two depths with values.']);
      const LOG = { depths: [0, 10], values: [1, 2] };
      expect(issues({ stripLogs: [{ holeId: 'H1', ...LOG }] }))
        .toEqual(['stripLogs.0.holeId: holeId matches no drillhole id (ids must be equal, with the same type).']);
      expect(issues({ drillholes: { holes: [{ ...HOLE, id: 7 }] }, stripLogs: [{ holeId: '7', ...LOG }] })[0])
        .toMatch(/^stripLogs\.0\.holeId: /);
      expect(issues({ drillholes: { holes: [{ ...HOLE, id: 7 }] }, stripLogs: [{ holeId: 7, ...LOG }] })).toEqual([]);
      expect(issues({ drillholes: { holes: [HOLE] }, camera: { viewState: { camera: { x: 1, y: 2 }, target: { x: 0, y: 0, z: 0 } } } }))
        .toEqual(['camera.viewState.camera.z: Invalid input: expected number, received undefined']);
    });
  });
});
