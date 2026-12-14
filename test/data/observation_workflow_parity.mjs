/* Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later */
import fs from 'node:fs';
import { withLibraryModules } from './vite_library.mjs';
await withLibraryModules(async (load) => {
  const api = await load('/src/data/geophysicsObservationWorkflows.js');
  const corrections = await load('/src/data/geophysicsCorrections.js');
  const item = JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
  const r = await api.runGeophysicsObservationWorkflow(item.workflow,item.inputs);
  const inspected = await corrections.inspectGeophysicsCorrections(item.python_corrected);
  const igrf = await api.runGeophysicsObservationWorkflow(item.igrf_workflow,item.igrf_inputs);
  fs.writeFileSync(process.argv[3],JSON.stringify({state:r.state,issues:r.issues,inspected,igrf,corrected:r.artifacts.corrected,grid:r.artifacts.grid?.data,edges:r.artifacts.edges?.data}));
});
