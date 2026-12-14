/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { describe, expect, it } from 'vitest';
import BASELODE_STYLE from '../src/data/baselode_style.json' with { type: 'json' };
import { ASSAY_COLOR_PALETTE_10 } from '../src/viz/assayColorScale.js';
import {
  MULTI_SERIES_COLORWAY,
  STRIPLOG_AXIS_TICK_FONT_SIZE,
  STRIPLOG_AXIS_TITLE_FONT_SIZE,
  STRIPLOG_COMPACT_MARGIN,
  STRIPLOG_XAXIS_TITLE_STANDOFF,
} from '../src/viz/drillholeViz.js';
import { NO_DATA_COLOR, PRESENCE_COLOR } from '../src/viz/drillholeColorTexture.js';

describe('shared style', () => {
  it('data colours come from the shared style JSON', () => {
    const colours = BASELODE_STYLE.data_colours;
    expect(ASSAY_COLOR_PALETTE_10).toEqual(colours.assay_ramp);
    expect(MULTI_SERIES_COLORWAY).toEqual(colours.multi_series);
    expect(NO_DATA_COLOR).toBe(colours.no_data);
    expect(PRESENCE_COLOR).toBe(colours.presence);
    expect(ASSAY_COLOR_PALETTE_10).toHaveLength(10);
  });

  it('strip-log layout defaults come from the shared style JSON', () => {
    const striplog = BASELODE_STYLE.striplog;
    expect(STRIPLOG_COMPACT_MARGIN).toEqual(striplog.margin);
    expect(STRIPLOG_AXIS_TICK_FONT_SIZE).toBe(striplog.tick_font_size);
    expect(STRIPLOG_AXIS_TITLE_FONT_SIZE).toBe(striplog.title_font_size);
    expect(STRIPLOG_XAXIS_TITLE_STANDOFF).toBe(striplog.xaxis_title_standoff);
  });
});
