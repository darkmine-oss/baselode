/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { z } from 'zod';
import {
  BASELODE_TOOL_UI_KINDS,
  BASELODE_TOOL_UI_SCHEMA_CONTRACTS,
  resolveBaselodeToolUiToolNames,
} from './contractCore.js';
import { BASELODE_TOOL_UI_SIZE_LIMITS, formatSizeLimit } from './sizeLimits.js';

const K = BASELODE_TOOL_UI_KINDS;

// What each tool shows and when a model should use it. The JSON Schema
// carries the field-level descriptions.
export const BASELODE_TOOL_UI_DESCRIPTIONS = Object.freeze({
  [K.STRIP_LOG]: 'Show a downhole strip log for one drillhole: tracks of assays, geophysical '
    + 'logs or lithology codes side by side against depth. Use it to show how values change '
    + 'down a hole. Put the hole\'s rows in hole.points and add one track per property.',
  [K.STRIP_LOG_GRID]: 'Show strip logs for several drillholes side by side, with the same '
    + 'tracks against one depth axis. Use it to compare or correlate holes, such as lithology '
    + 'and grade across a section. Put each hole\'s rows in holes[].points and add one track per property.',
  [K.SCENE_3D]: 'Show an interactive 3D scene of drillhole traces, with optional structural '
    + 'discs, a block model and map images laid flat. Use it for the spatial layout of holes '
    + 'and models. Coordinates are projected map metres with z up.',
  [K.GEOPHYSICS_RASTER]: 'Show a gridded geophysics image (magnetics, gravity, radiometrics, '
    + 'elevation) with a colour scale and optional hill shading. Keep grids small: at most '
    + `${formatSizeLimit(BASELODE_TOOL_UI_SIZE_LIMITS[K.GEOPHYSICS_RASTER].cells)} cells per band, `
    + 'so thin large rasters before sending them.',
  [K.SCATTER_PLOT]: 'Show a scatter plot of two numeric columns, optionally coloured by a '
    + 'categorical column such as lithology. Use it to compare two variables, such as Au against Cu.',
  [K.HISTOGRAM_PLOT]: 'Show a histogram of one numeric column, optionally overlaid by group. '
    + 'Use it for the distribution of a single variable.',
  [K.BOX_PLOT]: 'Show a box-and-whisker plot of one numeric column, optionally one box per '
    + 'group. Use it to compare a variable across groups such as lithologies.',
  [K.VIOLIN_PLOT]: 'Show a violin plot of one numeric column, optionally one violin per group. '
    + 'Use it to compare distribution shapes across groups.',
  [K.TERNARY_PLOT]: 'Show a ternary plot of three columns as proportions of their sum, '
    + 'optionally coloured by a categorical column. Use it for three-part compositions.',
  [K.MAP]: 'Show points, lines and polygons on a map from GeoJSON, such as drillhole collars, '
    + 'hole traces, samples or tenements, optionally coloured by a grade or a category, with points '
    + 'sized and labelled. Use it for where things are and how a property varies across an area. '
    + 'Give positions as longitude and latitude, or eastings and northings with their crs (EPSG code).',
});

const jsonSchemaCache = new Map();

// Keep to JSON Schema that draft-07 validators read the same way as 2020-12
// ones (the MCP SDKs validate with draft-07 Ajv), and drop keywords that add
// nothing here and that some model APIs reject.
function tidy(node) {
  if (Array.isArray(node)) return node.map(tidy);
  if (!node || typeof node !== 'object') return node;
  const out = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === '$schema') continue;
    if (key === 'propertyNames' && value?.type === 'string' && Object.keys(value).length === 1) continue;
    out[key] = tidy(value);
  }
  // Fixed-length tuples of one type, such as [top, bottom] depths: draft-07
  // ignores prefixItems, so state them as items plus a length.
  if (Array.isArray(out.prefixItems)) {
    const first = JSON.stringify(out.prefixItems[0]);
    if (out.prefixItems.every((item) => JSON.stringify(item) === first)) {
      const length = out.prefixItems.length;
      out.items = out.prefixItems[0];
      out.minItems = length;
      out.maxItems = length;
      delete out.prefixItems;
    } else {
      throw new Error('Tool UI schemas may only use tuples whose items share one type.');
    }
  }
  return out;
}

/**
 * JSON Schema for one Tool UI result, with the field descriptions. It uses
 * keywords that draft-07 and 2020-12 validators read alike, and has no
 * `$schema`. A fresh copy on each call.
 */
export function getBaselodeToolUiJsonSchema(kind) {
  if (typeof kind !== 'string' || !Object.hasOwn(BASELODE_TOOL_UI_SCHEMA_CONTRACTS, kind)) {
    throw new TypeError(`Unknown Baselode Tool UI kind: ${String(kind)}`);
  }
  const contract = BASELODE_TOOL_UI_SCHEMA_CONTRACTS[kind];
  if (!jsonSchemaCache.has(kind)) {
    // io 'input': fields with defaults stay optional, as callers send them.
    const schema = tidy(z.toJSONSchema(contract.schema, { io: 'input' }));
    delete schema.description;
    jsonSchemaCache.set(kind, JSON.stringify(schema));
  }
  return JSON.parse(jsonSchemaCache.get(kind));
}

/**
 * Tool definitions for model APIs: one `{ kind, name, description,
 * inputSchema }` per widget. `inputSchema` describes the visualisation
 * payload, so it is the tool's parameters when the model writes the payload
 * itself (pair with `payloadSource: 'args'` in the assistant-ui toolkit), and
 * the tool's output schema when a backend tool returns it.
 *
 * Options: `toolNames` renames tools as in `resolveBaselodeToolUiToolNames`;
 * `kinds` limits and orders the widgets; `descriptions` replaces the
 * description of any kind.
 */
export function getBaselodeToolDefinitions(options = {}) {
  const { toolNames, kinds, descriptions = {} } = options;
  const names = resolveBaselodeToolUiToolNames(toolNames);
  const allKinds = Object.keys(BASELODE_TOOL_UI_SCHEMA_CONTRACTS);
  const selected = kinds ?? allKinds;
  if (!Array.isArray(selected)) throw new TypeError('kinds must be an array of Baselode Tool UI kinds.');
  const unknown = [...selected, ...Object.keys(descriptions)].filter((kind) => !allKinds.includes(kind));
  if (unknown.length) throw new TypeError(`Unknown Baselode Tool UI kind: ${unknown.join(', ')}`);
  return [...new Set(selected)].map((kind) => ({
    kind,
    name: names[kind],
    description: descriptions[kind] ?? BASELODE_TOOL_UI_DESCRIPTIONS[kind],
    inputSchema: getBaselodeToolUiJsonSchema(kind),
  }));
}
