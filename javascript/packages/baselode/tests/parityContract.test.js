/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * Copyright (C) 2026 Darkmine Pty Ltd
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

import * as api from '../src/index.js';
import { Extent } from '../src/extent/Extent.js';

// Plotly needs a browser to load; only the export names matter here.
vi.mock('plotly.js-dist-min', () => ({ default: {} }));

const contract = JSON.parse(
  readFileSync(new URL('../../../../test/data/parity_contract.json', import.meta.url), 'utf8')
);

describe('cross-language parity contract', () => {
  it('exports every symbol the contract declares for JavaScript', () => {
    const missing = contract.capabilities.flatMap((capability) =>
      (capability.jsExports || []).filter((name) => !(name in api)).map((name) => `${capability.name}: ${name}`)
    );
    expect(missing).toEqual([]);
  });

  it('gives Extent every method the contract declares', () => {
    const missing = contract.capabilities.flatMap((capability) =>
      (capability.jsMethods || [])
        .filter((method) => typeof Extent.prototype[method] !== 'function' && typeof Extent[method] !== 'function')
        .map((method) => `${capability.name}: ${method}`)
    );
    expect(missing).toEqual([]);
  });
});
