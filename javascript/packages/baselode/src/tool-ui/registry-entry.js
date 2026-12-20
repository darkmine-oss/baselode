/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// `baselode/tool-ui/registry`: the Tool UI contract registry without the
// directly exported 3D scene and raster components, so that no bundler or
// native ES module loader pulls three.js in until a 3D result is rendered.
export * from './contracts.js';
export {
  BASELODE_TOOL_UI_SCHEMA_CONTRACTS,
  getBaselodeToolUiSchemaContract,
  getBaselodeToolUiSchemaContractByToolName,
} from './contractCore.js';
export * from './toolDefinitions.js';
export { setBaselodeMapLibre } from './maplibre.js';
export { BaselodeToolUiThemeProvider } from './hostTheme.js';
export {
  BASELODE_TOOL_UI_SIZE_LIMITS,
  mergeBaselodeStripLogPoints,
  sampleBaselodeToolUiIndexes,
  sampleBaselodeToolUiRows,
} from './sizeLimits.js';

export { BASELODE_TOOL_UI_EVENT_TYPES, describeBaselodeToolUiEvent } from './events.js';
export { BASELODE_TOOL_UI_RESULT_VERSION, upgradeBaselodeToolUiResult } from './versions.js';
