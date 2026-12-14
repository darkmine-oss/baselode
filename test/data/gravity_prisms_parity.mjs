/* Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later */
import {readFileSync,writeFileSync} from 'node:fs';
import { withLibraryModules } from './vite_library.mjs';
await withLibraryModules(async (load) => {
 const api=await load('/src/data/geophysicsGravityPrisms.js'),input=JSON.parse(readFileSync(process.argv[2],'utf8'));
 const result=api.validateGeophysicsGravityPrisms(input.request),negative=input.negative.map(v=>{const r=api.validateGeophysicsGravityPrisms(v);return {state:r.state,code:r.issues[0]?.code,request:r.request};});
 writeFileSync(process.argv[3],JSON.stringify({result,negative,descriptor:api.describeGeophysicsGravityPrisms()}));
});
