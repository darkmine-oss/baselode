/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { readFileSync } from 'node:fs';
import Ajv from 'ajv';
import Ajv2020 from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import {
  BASELODE_TOOL_UI_DESCRIPTIONS,
  BASELODE_TOOL_UI_SCHEMA_CONTRACTS,
  BASELODE_TOOL_UI_RESULT_VERSION,
  BASELODE_TOOL_UI_SIZE_LIMITS,
  BASELODE_TOOL_UI_TOOL_NAMES,
  getBaselodeToolDefinitions,
  getBaselodeToolUiJsonSchema,
  parseBaselodeToolUiResult,
} from '../src/tool-ui/contracts-entry.js';
import { resolveBlockStats } from '../src/tool-ui/Baselode3DSceneToolUI.jsx';

const KINDS = Object.keys(BASELODE_TOOL_UI_SCHEMA_CONTRACTS);

// One realistic valid payload per widget (the guide's strip-log example included).
const rows = [
  { au_ppm: 0.11, cu_pct: 0.02, ni_pct: 0.4, lithology: 'SAP' },
  { au_ppm: 0.35, cu_pct: 0.05, ni_pct: 0.2, lithology: 'BAS' },
];
const VALID = {
  'strip-log': {
    id: 'strip-log-BLDD001',
    hole: {
      id: 'BLDD001',
      points: [
        { from: 0, to: 12, au_ppm: 0.11, lithology: 'SAP' },
        { from: 12, to: 24, au_ppm: 0.35, lithology: 'BAS' },
      ],
      metadata: { project: 'Demo', collar_x: 400100 },
    },
    tracks: [
      { property: 'au_ppm', label: 'Au ppm', displayType: 'numeric', chartType: 'bar', logScale: true },
      { property: 'lithology', label: 'Lithology', displayType: 'categorical', colourMap: { SAP: '#c49a6c' } },
    ],
    propertyMeta: { au_ppm: { label: 'Au', unit: 'ppm', sourceAttribute: null } },
    defaultDepthRange: [0, 20],
  },
  'strip-log-grid': {
    id: 'logs-section-A',
    holes: [
      { id: 'BLDD001', points: [{ from: 0, to: 12, au_ppm: 0.11, lithology: 'SAP' }] },
      { id: 'BLDD002', label: 'BLDD002 (east)', points: [{ from: 0, to: 8, au_ppm: 0.4, lithology: 'BAS' }] },
    ],
    tracks: [
      { property: 'au_ppm', chartType: 'bar' },
      { property: 'lithology', displayType: 'categorical' },
    ],
    defaultDepthRange: [0, 20],
  },
  '3d-scene': {
    id: 'scene',
    background: 'black',
    drillholes: { holes: [{ id: 'H1', points: [{ x: 0, y: 0, z: 0, md: 0 }, { x: 0, y: 0, z: -50, md: 50 }] }] },
    stripLogs: [{ holeId: 'H1', depths: [0, 25, 50], values: [0.1, 0.4, 0.2] }],
    structuralDiscs: { structures: [{ hole_id: 'H1', depth: 10, dip: 45, azimuth: 90 }], visible: true },
    rasterOverlays: [{ source: { type: 'url', url: 'https://example.org/tmi.png' }, bounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 } }],
    camera: { fitToBounds: true, focusPadding: 1.5 },
  },
  'geophysics-raster': {
    id: 'tmi',
    raster: { data: [[[1, 2], [null, 4]]], transform: [10, 0, 0, 0, -10, 20], crs: 'EPSG:28350', nodata: -9999 },
    palette: 'viridis',
    stretch: { mode: 'relative', low: 2, high: 98 },
    hillshade: { enabled: true, zFactor: 'auto' },
  },
  'scatter-plot': { id: 's', rows, xProp: 'au_ppm', yProp: 'cu_pct', colorBy: 'lithology', log: { x: true } },
  'histogram-plot': { id: 'h', rows, prop: 'au_ppm', groupBy: 'lithology', bins: 20 },
  'box-plot': { id: 'b', rows, prop: 'au_ppm', groupBy: 'lithology', showOutliers: true },
  'violin-plot': { id: 'v', rows, prop: 'au_ppm', showBox: true },
  'ternary-plot': { id: 't', rows, aProp: 'au_ppm', bProp: 'cu_pct', cProp: 'ni_pct' },
  map: {
    id: 'm',
    data: {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', id: 'H1', geometry: { type: 'Point', coordinates: [400100, 6500200] }, properties: { depth: 120 } },
        { type: 'Feature', id: 'H1 trace', geometry: { type: 'LineString', coordinates: [[400100, 6500200], [400140, 6500210]] } },
        { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[400000, 6500100], [400400, 6500100], [400400, 6500300], [400000, 6500100]]] }, properties: { tenement: 'E 01/1' } },
      ],
    },
    crs: 'EPSG:28350',
    colorBy: 'depth',
    basemap: 'none',
  },
};

// Payloads that break a required field or type in each schema.
const INVALID = {
  'strip-log': { ...VALID['strip-log'], tracks: [] },
  'strip-log-grid': { ...VALID['strip-log-grid'], holes: [] },
  '3d-scene': { ...VALID['3d-scene'], background: 'grey' },
  'geophysics-raster': { ...VALID['geophysics-raster'], palette: 'not-a-palette' },
  'scatter-plot': { id: 's', rows },
  'histogram-plot': { id: 'h', rows, prop: 'au_ppm', bins: 0 },
  'box-plot': { id: 'b', rows: 'not rows', prop: 'au_ppm' },
  'violin-plot': { id: '', rows, prop: 'au_ppm' },
  'ternary-plot': { id: 't', rows, aProp: 'au_ppm', bProp: 'cu_pct' },
  map: { id: 'm', data: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: ['east', 1] } }] } },
};

// Every property of every object in the schema carries a description.
function undescribed(node, path = '$', out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    node.forEach((child, i) => undescribed(child, `${path}[${i}]`, out));
    return out;
  }
  for (const [name, child] of Object.entries(node.properties || {})) {
    if (!child.description) out.push(`${path}.${name}`);
    undescribed(child, `${path}.${name}`, out);
  }
  for (const key of ['items', 'additionalProperties', 'anyOf', 'oneOf', 'prefixItems']) {
    if (node[key] && typeof node[key] === 'object') undescribed(node[key], `${path}.${key}`, out);
  }
  return out;
}

describe('Baselode Tool UI tool definitions', () => {
  it('describes every widget under its canonical tool name', () => {
    const definitions = getBaselodeToolDefinitions();
    expect(definitions.map((d) => d.kind)).toEqual(KINDS);
    for (const definition of definitions) {
      expect(definition.name).toBe(BASELODE_TOOL_UI_TOOL_NAMES[definition.kind]);
      expect(definition.description).toBe(BASELODE_TOOL_UI_DESCRIPTIONS[definition.kind]);
      expect(definition.description.length).toBeGreaterThan(40);
      expect(definition.inputSchema.type).toBe('object');
    }
  });

  it('renames, selects, orders and redescribes tools', () => {
    const definitions = getBaselodeToolDefinitions({
      toolNames: { 'scatter-plot': 'plot_assays' },
      kinds: ['scatter-plot', 'strip-log', 'scatter-plot'],
      descriptions: { 'strip-log': 'Our strip log.' },
    });
    expect(definitions.map((d) => [d.kind, d.name])).toEqual([
      ['scatter-plot', 'plot_assays'],
      ['strip-log', 'baselode_strip_log'],
    ]);
    expect(definitions[1].description).toBe('Our strip log.');
  });

  it('rejects unknown kinds and bad options', () => {
    expect(() => getBaselodeToolDefinitions({ kinds: ['heatmap'] })).toThrow(/Unknown Baselode Tool UI kind: heatmap/);
    expect(() => getBaselodeToolDefinitions({ descriptions: { heatmap: 'x' } })).toThrow(/heatmap/);
    expect(() => getBaselodeToolDefinitions({ kinds: 'strip-log' })).toThrow(/array/);
    expect(() => getBaselodeToolDefinitions({ toolNames: { 'strip-log': 'baselode_3d_scene' } })).toThrow(/unique/);
    expect(() => getBaselodeToolUiJsonSchema('heatmap')).toThrow(/heatmap/);
    expect(() => getBaselodeToolUiJsonSchema(['strip-log'])).toThrow(/Unknown/);
    expect(() => getBaselodeToolUiJsonSchema('toString')).toThrow(/Unknown/);
  });

  it('returns a fresh schema on each call', () => {
    const first = getBaselodeToolUiJsonSchema('strip-log');
    first.properties.id.description = 'changed';
    delete first.required;
    const second = getBaselodeToolUiJsonSchema('strip-log');
    expect(second.properties.id.description).not.toBe('changed');
    expect(second.required).toContain('hole');
  });

  describe.each(KINDS)('%s', (kind) => {
    const schema = getBaselodeToolUiJsonSchema(kind);
    const validate = new Ajv2020({ strict: true, allowUnionTypes: true, allErrors: true }).compile(schema);
    // The MCP SDKs validate tool schemas with draft-07 Ajv.
    const validate07 = new Ajv({ strict: true, allowUnionTypes: true, allErrors: true }).compile(schema);

    it('is plain JSON Schema that model APIs accept', () => {
      const text = JSON.stringify(schema);
      expect(text).not.toContain('$schema');
      expect(text).not.toContain('propertyNames');
      expect(text).not.toContain('$ref');
      expect(text).not.toContain('prefixItems');
      expect(schema.description).toBeUndefined();
      expect(schema.required).toContain('id');
    });

    it('describes every field', () => {
      expect(undescribed(schema)).toEqual([]);
    });

    it('accepts what the zod schema accepts', () => {
      expect(parseBaselodeToolUiResult(kind, VALID[kind]).success).toBe(true);
      expect(validate(VALID[kind]), JSON.stringify(validate.errors)).toBe(true);
      expect(validate07(VALID[kind]), JSON.stringify(validate07.errors)).toBe(true);
    });

    it('rejects what the zod schema rejects', () => {
      expect(parseBaselodeToolUiResult(kind, INVALID[kind]).success).toBe(false);
      expect(validate(INVALID[kind])).toBe(false);
      expect(validate07(INVALID[kind])).toBe(false);
    });
  });

  it('keeps fixed-length numeric tuples', () => {
    const strip = getBaselodeToolUiJsonSchema('strip-log').properties.defaultDepthRange;
    expect(strip).toMatchObject({ type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 });
    const raster = getBaselodeToolUiJsonSchema('geophysics-raster');
    expect(raster.properties.raster.properties.transform.anyOf[0]).toMatchObject({ minItems: 6, maxItems: 6 });
    const validate07 = new Ajv({ allowUnionTypes: true }).compile(getBaselodeToolUiJsonSchema('strip-log'));
    expect(validate07({ ...VALID['strip-log'], defaultDepthRange: [0, 1, 2] })).toBe(false);
    expect(validate07({ ...VALID['strip-log'], defaultDepthRange: [0, 'deep'] })).toBe(false);
  });
});

describe('3D scene block colour scale', () => {
  it('uses stats that name a type', () => {
    const stats = { type: 'numeric', min: 0, max: 9 };
    expect(resolveBlockStats({ data: [{ au: 1 }], selectedProperty: 'au', stats })).toBe(stats);
  });

  it('computes numeric and categorical stats when they are missing', () => {
    const data = [{ au: 3 }, { au: -1 }, { au: null }, { au: 7 }];
    expect(resolveBlockStats({ data, selectedProperty: 'au' })).toMatchObject({ type: 'numeric', min: -1, max: 7 });
    expect(resolveBlockStats({ data, selectedProperty: 'au', stats: {} })).toMatchObject({ type: 'numeric' });
    expect(resolveBlockStats({ data: [{ au: 1 }, { au: '' }, { au: 3 }], selectedProperty: 'au' }))
      .toMatchObject({ type: 'numeric', min: 1, max: 3 });
    const rocks = [{ rock: 'BAS' }, { rock: 'SAP' }, { rock: 'BAS' }];
    expect(resolveBlockStats({ data: rocks, selectedProperty: 'rock' }))
      .toMatchObject({ type: 'categorical', categories: ['BAS', 'SAP'] });
  });

  it('handles models too large to spread into Math.min', () => {
    const data = Array.from({ length: 300_000 }, (_, i) => ({ grade: i }));
    expect(resolveBlockStats({ data, selectedProperty: 'grade' })).toMatchObject({ min: 0, max: 299_999 });
  });
});

describe('3D scene block colour scale with older stats', () => {
  it('completes partial stats and reads numeric text as numbers', () => {
    const rows = [{ rock: 'BAS' }, { rock: 'SAP' }];
    expect(resolveBlockStats({ data: rows, selectedProperty: 'rock', stats: { type: 'categorical', value_counts: { SAP: 1, BAS: 1 } } }))
      .toMatchObject({ type: 'categorical', categories: ['SAP', 'BAS'] });
    expect(resolveBlockStats({ data: rows, selectedProperty: 'rock', stats: { type: 'categorical' } }))
      .toMatchObject({ type: 'categorical', categories: ['BAS', 'SAP'] });
    expect(resolveBlockStats({ data: [{ g: 1 }, { g: '1.0' }, { g: 2 }], selectedProperty: 'g' }))
      .toMatchObject({ type: 'numeric', min: 1, max: 2 });
    expect(resolveBlockStats({ data: [{ g: 1 }, { g: '1.0' }], selectedProperty: 'g', stats: { type: 'categorical' } }))
      .toMatchObject({ type: 'categorical' });
  });

  it('keeps supplied category order and ranges without a type', () => {
    const rows = [{ rock: 'BAS' }, { rock: 'SAP' }];
    expect(resolveBlockStats({ data: rows, selectedProperty: 'rock', stats: { categories: ['SAP', 'BAS'] } }))
      .toMatchObject({ type: 'categorical', categories: ['SAP', 'BAS'] });
    expect(resolveBlockStats({ data: [{ au: 5 }], selectedProperty: 'au', stats: { min: 0, max: 10 } }))
      .toMatchObject({ type: 'numeric', min: 0, max: 10 });
  });
});

describe('Python copy of the tool definitions', () => {
  it('matches getBaselodeToolDefinitions (run python scripts/sync_tool_ui_definitions.py after a schema change)', () => {
    const file = new URL('../../../../python/src/baselode/tool_ui/tool_ui_definitions.json', import.meta.url);
    const python = JSON.parse(readFileSync(file, 'utf8'));
    expect(python).toEqual({
      tools: getBaselodeToolDefinitions(),
      sizeLimits: BASELODE_TOOL_UI_SIZE_LIMITS,
      resultVersion: BASELODE_TOOL_UI_RESULT_VERSION,
    });
  });
});
