/* Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later */
// Tool UI contracts for the Python side.
//
//   node tool_ui_parity.mjs definitions <out.json>
//     Writes the model tool definitions (getBaselodeToolDefinitions) in the
//     layout of python/src/baselode/tool_ui/tool_ui_definitions.json.
//
//   node tool_ui_parity.mjs check <in.json> <out.json>
//     Reads [{ kind, payload }] and writes [{ success, issues, columnTypes }],
//     parsing each payload with the widget's zod schema, the check the widgets
//     run; columnTypes is the strip-log widget's classifyColumns of hole.points.
//
//   node tool_ui_parity.mjs limits <in.json> <out.json>
//     Reads { samples: [{ count, maxRows, seed }], merges: [{ points, maxPoints, categorical? }] }
//     and writes { samples, merges } from sampleBaselodeToolUiIndexes and
//     mergeBaselodeStripLogPoints.
import fs from 'node:fs';
import { withLibraryModules } from './vite_library.mjs';

const [mode, ...paths] = process.argv.slice(2);

await withLibraryModules(async (load) => {
  const api = await load('/src/tool-ui/contracts-entry.js');
  const { classifyColumns } = await load('/src/data/columnMeta.js');
  if (mode === 'definitions') {
    const document = {
      tools: api.getBaselodeToolDefinitions(),
      sizeLimits: api.BASELODE_TOOL_UI_SIZE_LIMITS,
      resultVersion: api.BASELODE_TOOL_UI_RESULT_VERSION,
    };
    fs.writeFileSync(paths[0], `${JSON.stringify(document, null, 2)}\n`);
    return;
  }
  if (mode === 'check') {
    const cases = JSON.parse(fs.readFileSync(paths[0], 'utf8'));
    const results = cases.map(({ kind, payload }) => {
      const parsed = api.BASELODE_TOOL_UI_SCHEMA_CONTRACTS[kind].schema.safeParse(payload);
      return {
        success: parsed.success,
        // How the strip-log widget will read each column.
        columnTypes: kind === 'strip-log' && parsed.success
          ? classifyColumns(parsed.data.hole.points).byType
          : null,
        issues: parsed.success ? [] : parsed.error.issues.map((issue) => ({
          path: issue.path.map(String),
          message: issue.message,
        })),
      };
    });
    fs.writeFileSync(paths[1], JSON.stringify(results));
    return;
  }
  if (mode === 'limits') {
    const { samples = [], merges = [] } = JSON.parse(fs.readFileSync(paths[0], 'utf8'));
    fs.writeFileSync(paths[1], JSON.stringify({
      samples: samples.map(({ count, maxRows, seed }) => api.sampleBaselodeToolUiIndexes(count, maxRows, { seed })),
      merges: merges.map(({ points, maxPoints, categorical }) => api.mergeBaselodeStripLogPoints(
        points, maxPoints, { categorical },
      )),
    }));
    return;
  }
  throw new Error(`unknown mode ${mode}; use definitions, check or limits`);
});
