/* Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later */
import {readFileSync,writeFileSync} from 'node:fs';
import { withLibraryModules } from './vite_library.mjs';
await withLibraryModules(async (load) => {const api=await load('/src/data/geophysicsPotentialFieldOperator.js'),p=JSON.parse(readFileSync(process.argv[2],'utf8')),suffix=process.argv[4]==='inverse'?'PotentialFieldGridInversion':'PotentialFieldOperator';writeFileSync(process.argv[3],JSON.stringify({descriptor:api['describeGeophysics'+suffix](),reports:p.map(api['validateGeophysics'+suffix])}));});
