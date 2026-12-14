/* Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later */
import fs from 'node:fs';
import { withLibraryModules } from './vite_library.mjs';
await withLibraryModules(async (load) => {
  const api = await load('/src/data/geophysicsObservationWorkflows.js');
  const corrections = await load('/src/data/geophysicsCorrections.js');
  const item = JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
  const inspect=await corrections.inspectGeophysicsCorrections(item.terrain_observations);
  const gate=await api.runGeophysicsObservationWorkflow(item.workflow,{survey:item.survey});
  const project=await corrections.reprojectGeophysicsObservations(item.terrain_observations,{target_crs:'EPSG:4326',datum_policy:'backend',event_id:'js-project',evidence:'checked'});
  fs.writeFileSync(process.argv[3],JSON.stringify({inspect,project,gate}));
});
