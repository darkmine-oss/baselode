/* Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later */
import fs from 'node:fs';
import { withLibraryModules } from './vite_library.mjs';
await withLibraryModules(async (load) => {
  const api = await load('/src/data/geophysicsCorrections.js');
  const item = JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
  const inspected = await api.inspectGeophysicsCorrections(item.python_output);
  const first = await api.reprojectGeophysicsObservations(item.survey,item.options);
  const levelled = await api.reprojectGeophysicsObservations(item.levelled,{...item.options,target_crs:'EPSG:4326'});
  const back = await api.reprojectGeophysicsObservations(item.python_output,{...item.options,event_id:'js-back'});
  const geographic = await api.reprojectGeophysicsObservations(first.observations,{...item.options,target_crs:'EPSG:4326',event_id:'js-geographic'});
  fs.writeFileSync(process.argv[3],JSON.stringify({inspected,first,levelled,back,geographic}));
});
