/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { describe, expect, it } from 'vitest';

import { BASELODE_TEMPLATE } from '../src/viz/baselodeTemplate.js';
import { BASELODE_DARK_TEMPLATE } from '../src/viz/baselodeDarkTemplate.js';

describe('shared chart style', () => {
  it('uses the plotly.js axis title form, not the Python-only title_font', () => {
    for (const template of [BASELODE_TEMPLATE, BASELODE_DARK_TEMPLATE]) {
      expect(template.layout.xaxis.title_font).toBeUndefined();
      expect(template.layout.xaxis.title.font.color).toBeDefined();
    }
  });
});
