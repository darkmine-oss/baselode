/* Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later */
import fs from 'node:fs';
import { withLibraryModules } from './vite_library.mjs';
await withLibraryModules(async (load) => {
  const api = await load('/src/data/geophysicsCorrections.js');
  const item = JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
  const analysis = await api.analyzeGeophysicsCrossovers(item.survey,item.analysis);
  const inspected = await api.inspectGeophysicsCorrections(item.python_output);
  const first = await api.levelGeophysicsMagneticLines(item.survey,item.options);
  const second = await api.levelGeophysicsMagneticLines(item.python_output,{...item.options,channel:'other',event_id:'js-other'});
  fs.writeFileSync(process.argv[3],JSON.stringify({analysis,inspected,first,second}));
});
