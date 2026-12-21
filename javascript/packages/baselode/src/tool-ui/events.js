/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/** The `onEvent` type each Tool UI callback is reported as. */
export const BASELODE_TOOL_UI_EVENT_TYPES = Object.freeze({
  onPropertyChange: 'property-change',
  onTrackChange: 'track-change',
  onIntervalClick: 'interval-click',
  onDepthRangeChange: 'depth-range-change',
  onViewChange: 'view-change',
  onHoleClick: 'hole-click',
  onFeatureClick: 'feature-click',
  onStructureClick: 'structure-click',
  onBlockClick: 'block-click',
  onPointClick: 'point-click',
  onSelectionChange: 'selection-change',
});

const MAX_LISTED = 5;

// Numbers of 1 or more keep two decimals (coordinates and tonnages keep
// every whole digit); smaller ones keep four significant digits, so an assay
// of 0.003 stays 0.003. Depths are shown to the centimetre.
function text(value) {
  if (value == null || value === '') return null;
  if (typeof value !== 'number') return String(value);
  if (!Number.isFinite(value)) return null;
  return `${Math.abs(value) >= 1 ? +value.toFixed(2) : +value.toPrecision(4)}`;
}

// Identifiers are shown exactly as given, never rounded.
function identifier(value) {
  return value == null || value === '' ? null : String(value);
}

function metres(value) {
  const depth = Number(value);
  return value == null || value === '' || !Number.isFinite(depth) ? null : `${+depth.toFixed(2)} m`;
}

function joinParts(parts) {
  return parts.filter(Boolean).join(', ');
}

function rowsSummary(payload) {
  const indexes = Array.isArray(payload?.rowIndexes) ? payload.rowIndexes : [];
  if (!indexes.length) return null;
  const shown = indexes.slice(0, MAX_LISTED).join(', ');
  const more = indexes.length > MAX_LISTED ? ` and ${indexes.length - MAX_LISTED} more` : '';
  return `${indexes.length === 1 ? 'row' : 'rows'} ${shown}${more}`;
}

function blockSummary(block) {
  if (!block || typeof block !== 'object') return null;
  const at = ['x', 'y', 'z'].map((axis) => text(block[axis])).filter((v) => v != null);
  const values = Object.entries(block)
    .filter(([key, value]) => !['x', 'y', 'z', 'dx', 'dy', 'dz'].includes(key)
      && !key.startsWith('_') && (typeof value === 'number' || typeof value === 'string'))
    .slice(0, MAX_LISTED)
    .map(([key, value]) => `${key} ${text(value)}`);
  return joinParts([at.length === 3 ? `at (${at.join(', ')})` : null, ...values]);
}

/**
 * A short sentence describing a Tool UI event, for sending back to the model
 * as a follow-up message, or null for an event it cannot describe.
 *
 * Parameters
 * ----------
 * event : { type, kind?, toolName?, payload }
 *     An event from the assistant-ui toolkit's `onEvent`, or `{ type,
 *     payload }` built from a widget callback (types in
 *     BASELODE_TOOL_UI_EVENT_TYPES).
 *
 * Returns
 * -------
 * string | null
 */
export function describeBaselodeToolUiEvent(event) {
  const payload = event?.payload || {};
  switch (event?.type) {
    case 'hole-click':
      return `The user clicked drillhole ${identifier(payload.holeId) ?? '(unknown)'}${
        payload.md != null && metres(payload.md) ? ` at ${metres(payload.md)} measured depth` : ''}.`;
    case 'feature-click': {
      const name = identifier(payload.label) ?? identifier(payload.id);
      return `The user clicked ${name ?? 'a feature'} on the map.`;
    }
    case 'structure-click': {
      const details = joinParts([
        text(payload.structure_type),
        payload.depth != null && metres(payload.depth) ? `at ${metres(payload.depth)}` : null,
        payload.dip != null && text(payload.dip) ? `dip ${text(payload.dip)}°` : null,
        payload.azimuth != null && text(payload.azimuth) ? `azimuth ${text(payload.azimuth)}°` : null,
      ]);
      return `The user clicked a structural measurement on drillhole ${identifier(payload.hole_id) ?? '(unknown)'}${
        details ? ` (${details})` : ''}.`;
    }
    case 'block-click': {
      const details = blockSummary(payload.block);
      return `The user clicked a block-model block${details ? ` (${details})` : ''}.`;
    }
    case 'point-click': {
      const rows = rowsSummary(payload);
      if (!rows) return null;
      return `The user clicked ${rows} of the ${event.kind || 'chart'} data${
        payload.trace ? ` (series ${payload.trace})` : ''}.`;
    }
    case 'selection-change': {
      const rows = rowsSummary(payload);
      return rows
        ? `The user selected ${payload.rowIndexes.length} ${payload.rowIndexes.length === 1 ? 'row' : 'rows'} of the ${event.kind || 'chart'} data: ${rows}.`
        : `The user cleared the selection in the ${event.kind || 'chart'}.`;
    }
    case 'interval-click': {
      const range = payload.from != null && payload.to != null
        ? ` from ${metres(payload.from)} to ${metres(payload.to)}` : '';
      const hole = payload.holeId != null && text(payload.holeId) ? ` on hole ${text(payload.holeId)}` : '';
      return `The user clicked the ${text(payload.property) ?? 'strip-log'} interval${hole}${range}${
        payload.value != null && text(payload.value) ? ` (value ${text(payload.value)})` : ''}.`;
    }
    case 'depth-range-change': {
      const [top, bottom] = Array.isArray(payload.depthRange) ? payload.depthRange : [];
      if (metres(top) == null || metres(bottom) == null) return null;
      return `The user zoomed the strip log to ${metres(top)}–${metres(bottom)}.`;
    }
    case 'property-change':
      return `The user switched a strip-log track to ${text(payload.property) ?? 'another property'}.`;
    case 'track-change':
      return `The user changed the strip-log track ${text(payload.label ?? payload.property ?? payload.id) ?? ''}`.trimEnd() + '.';
    case 'view-change':
      return `The user changed the raster display${
        payload.palette ? ` (palette ${text(payload.palette)})` : ''}.`;
    default:
      return null;
  }
}
