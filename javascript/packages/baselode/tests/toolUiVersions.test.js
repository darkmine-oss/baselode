/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { describe, expect, it } from 'vitest';

import {
  BASELODE_TOOL_UI_RESULT_VERSION,
  parseBaselodeToolUiResult,
  safeParseSerializableBaselodeScatterPlot,
  upgradeBaselodeToolUiResult,
} from '../src/tool-ui/contracts-entry.js';
import { upgradeToolUiResultWith } from '../src/tool-ui/versions.js';

const scatter = { id: 'xy', rows: [{ au: 1, ag: 2 }], xProp: 'au', yProp: 'ag' };

describe('Tool UI result versions', () => {
  it('reads a result without a version as the current format', () => {
    expect(BASELODE_TOOL_UI_RESULT_VERSION).toBe(1);
    expect(upgradeBaselodeToolUiResult('scatter-plot', scatter)).toBe(scatter);
    expect(parseBaselodeToolUiResult('scatter-plot', scatter).success).toBe(true);
    expect(parseBaselodeToolUiResult('scatter-plot', { ...scatter, version: 1 }).success).toBe(true);
  });

  it('rejects a result from a newer format with a message saying so', () => {
    const parsed = parseBaselodeToolUiResult('scatter-plot', { ...scatter, version: 2 });
    expect(parsed.success).toBe(false);
    expect(parsed.error.issues[0].path).toEqual(['version']);
    expect(parsed.error.issues[0].message).toMatch(/newer payload format/);
    expect(safeParseSerializableBaselodeScatterPlot({ ...scatter, version: 2 })).toBeNull();
    for (const version of [0, 1.5, '1']) {
      expect(parseBaselodeToolUiResult('scatter-plot', { ...scatter, version }).success).toBe(false);
    }
  });

  it('runs each step from the saved version to the current one, for that kind only', () => {
    // A simulated v1 -> v2 -> v3 history: v2 renamed xProp to x, v3 renamed x to xColumn.
    const steps = {
      'scatter-plot': {
        1: ({ xProp, ...rest }) => ({ ...rest, x: xProp }),
        2: ({ x, ...rest }) => ({ ...rest, xColumn: x }),
      },
    };
    const v1 = { id: 'xy', rows: [], xProp: 'au' };
    expect(upgradeToolUiResultWith('scatter-plot', v1, steps, 3)).toEqual({ id: 'xy', rows: [], xColumn: 'au', version: 3 });
    expect(upgradeToolUiResultWith('scatter-plot', { id: 'xy', rows: [], x: 'au', version: 2 }, steps, 3))
      .toEqual({ id: 'xy', rows: [], xColumn: 'au', version: 3 });
    expect(v1).toEqual({ id: 'xy', rows: [], xProp: 'au' });
    // Kinds with no step for a version pass through, with the version raised.
    expect(upgradeToolUiResultWith('histogram-plot', { id: 'h', rows: [] }, steps, 3))
      .toEqual({ id: 'h', rows: [], version: 3 });
    // Current, newer and malformed versions, and non-objects, are left for the schema.
    const current = { id: 'xy', rows: [], xColumn: 'au', version: 3 };
    expect(upgradeToolUiResultWith('scatter-plot', current, steps, 3)).toBe(current);
    const newer = { ...current, version: 4 };
    expect(upgradeToolUiResultWith('scatter-plot', newer, steps, 3)).toBe(newer);
    const malformed = { ...current, version: '1' };
    expect(upgradeToolUiResultWith('scatter-plot', malformed, steps, 3)).toBe(malformed);
    expect(upgradeToolUiResultWith('scatter-plot', null, steps, 3)).toBeNull();
    // Python reads a saved 1.0 as a float; both sides treat it as version 1.
    expect(upgradeToolUiResultWith('scatter-plot', { ...v1, version: 1.0 }, steps, 3))
      .toEqual({ id: 'xy', rows: [], xColumn: 'au', version: 3 });
  });
});
