/* Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later */
import fs from 'node:fs';
import { withLibraryModules } from './vite_library.mjs';
await withLibraryModules(async (load) => {
  const api = await load('/src/data/geophysicsCorrections.js');
  const item = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const inspected = await api.inspectGeophysicsCorrections(item.python_output);
  const second = await api.correctGeophysicsMagneticLag(item.python_output, { ...item.options, channel: 'other', lag_seconds: -.5, event_id: 'js-other' });
  const first = await api.correctGeophysicsMagneticLag(item.survey, item.options);
  fs.writeFileSync(process.argv[3], JSON.stringify({ inspected, first, second }));
});
