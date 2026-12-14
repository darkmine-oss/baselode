/* Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later */
import {readFileSync,writeFileSync} from 'node:fs';
import { withLibraryModules } from './vite_library.mjs';
await withLibraryModules(async (load) => {const api=await load('/src/data/geophysicsInversion.js'),p=JSON.parse(readFileSync(process.argv[2],'utf8'));const suffix=process.argv[4]==='magnetic_vector'?'MagneticVector':process.argv[4]==='susceptibility'?'Susceptibility':'Density';writeFileSync(process.argv[3],JSON.stringify({descriptor:api['describeGeophysics'+suffix+'Inversion'](),reports:p.map(api['validateGeophysics'+suffix+'Inversion'])}));});
