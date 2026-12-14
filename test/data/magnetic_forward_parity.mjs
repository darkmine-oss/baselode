/* Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later */
import {readFileSync,writeFileSync} from 'node:fs';
import { withLibraryModules } from './vite_library.mjs';
await withLibraryModules(async (load) => {
  const api=await load('/src/data/geophysicsMagneticForward.js');
  const input=JSON.parse(readFileSync(process.argv[2],'utf8'));
  const result=api.calculateGeophysicsMagneticForward(input.request);
  const negative=input.negative.map(p=>{const r=api.calculateGeophysicsMagneticForward(p);return {state:r.state,code:r.issues[0]?.code,fields:r.fields,sensitivities:r.sensitivities};});
  writeFileSync(process.argv[3],JSON.stringify({result,negative,descriptor:api.describeGeophysicsMagneticForward()}));
});
