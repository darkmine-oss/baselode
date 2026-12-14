/* Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later */
import fs from 'node:fs';
import { withLibraryModules } from './vite_library.mjs';
await withLibraryModules(async (load) => {
  const api=await load('/src/data/geophysicsMicrolevelling.js'),rasters=await load('/src/data/geophysicsRaster.js'),workflows=await load('/src/data/geophysicsWorkflows.js');
  const f=JSON.parse(fs.readFileSync(process.argv[2],'utf8')),r=rasters.createGeophysicsRaster(f.raster);
  fs.writeFileSync(process.argv[3],JSON.stringify({noise:api.estimateGeophysicsMagneticMicrolevelling(r,f.options),corrected:api.microlevelGeophysicsMagneticGrid(r,f.options),workflow:workflows.runGeophysicsWorkflow(f.workflow,{magnetic:r})}));
});
