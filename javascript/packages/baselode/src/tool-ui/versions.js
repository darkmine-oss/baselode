/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Tool UI results are saved in chat transcripts, so a result written for an
// older payload format must still draw after the format changes. Every
// result may carry `version`; a result without one is version 1.
//
// One version number covers every widget kind. A breaking change to any
// kind's payload raises it, and adds an upgrade step for that kind from the
// previous version; kinds without a step for a version pass through as they
// are. Steps run before validation, so the schemas only ever describe the
// current format.

export const BASELODE_TOOL_UI_RESULT_VERSION = 1;

// { [kind]: { [fromVersion]: (result) => resultInTheNextVersion } }
const UPGRADE_STEPS = Object.freeze({});

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Upgrade a result with the given steps. Exported for tests, which simulate
 * a format change; use upgradeBaselodeToolUiResult otherwise.
 *
 * @param {string} kind - Widget kind.
 * @param {*} value - The tool result.
 * @param {object} steps - `{ [kind]: { [fromVersion]: fn } }`.
 * @param {number} current - The version to upgrade to.
 * @returns {*} The upgraded result with `version` set to `current`, or
 *   `value` itself when it is already current, is not an object, or has a
 *   version the schema will reject (not a whole number from 1 to current).
 */
export function upgradeToolUiResultWith(kind, value, steps, current) {
  if (!isPlainObject(value)) return value;
  const from = value.version === undefined ? 1 : value.version;
  if (!Number.isInteger(from) || from < 1 || from >= current) return value;
  const kindSteps = steps[kind] || {};
  let result = value;
  for (let version = from; version < current; version += 1) {
    const step = kindSteps[version];
    if (step) result = step(result);
  }
  return { ...result, version: current };
}

/**
 * Bring a saved tool result up to the current payload format.
 *
 * parseBaselodeToolUiResult and the safeParseSerializable* helpers call this
 * before validating, so callers only need it to read an old result's fields
 * themselves.
 *
 * @param {string} kind - Widget kind, e.g. 'strip-log'.
 * @param {*} value - The tool result.
 * @returns {*} The result in the current format (the same object when it
 *   is already current).
 */
export function upgradeBaselodeToolUiResult(kind, value) {
  return upgradeToolUiResultWith(kind, value, UPGRADE_STEPS, BASELODE_TOOL_UI_RESULT_VERSION);
}
