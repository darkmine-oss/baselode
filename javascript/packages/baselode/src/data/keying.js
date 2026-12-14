/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { _COLUMN_LOOKUP, DEFAULT_COLUMN_MAP, HOLE_ID } from './datamodel.js';

/**
 * Normalize a field name to lowercase with underscores
 * @param {string} name - The field name to normalize
 * @returns {string} - The normalized field name
 */
export function normalizeFieldName(name) {
  return (name || '').toString().trim().toLowerCase().replace(/\s+/g, '_');
}

function columnOverrides(sourceColumnMap) {
  if (!sourceColumnMap) return null;
  const overrides = new Map();
  for (const [rawName, expectedName] of Object.entries(sourceColumnMap)) {
    if (rawName != null && expectedName != null) {
      overrides.set(normalizeFieldName(rawName), normalizeFieldName(expectedName));
    }
  }
  return overrides;
}

// The lookup table standardizeColumns has always used: a plain object, so
// unusual header names behave exactly as before.
function columnLookup(sourceColumnMap) {
  const lookup = { ..._COLUMN_LOOKUP };
  for (const [key, value] of columnOverrides(sourceColumnMap) ?? []) lookup[key] = value;
  return lookup;
}

function isMissingValue(value) {
  return value === undefined || value === null || value === '' || Number.isNaN(value);
}

// When several source columns map to one name, the first one holding a value
// wins, as pandas' groupby().first() does in the Python standardize_columns
// (an empty CSV cell is NaN there, so '' counts as missing).
function renameRow(row, mapColumn) {
  const renamed = {};
  for (const col of Object.keys(row)) {
    const key = mapColumn(col);
    const value = row[col];
    if (!Object.hasOwn(renamed, key) || (isMissingValue(renamed[key]) && !isMissingValue(value))) renamed[key] = value;
  }
  return renamed;
}

/**
 * A copy of a user column map holding only its normalized string mappings,
 * so later changes to the caller's map (or values inside it) cannot alter it.
 *
 * @param {Object} [sourceColumnMap] - Optional additional column mappings from user
 * @returns {Object|null} Normalized copy, or null when there are no mappings
 */
export function snapshotColumnMap(sourceColumnMap = null) {
  const overrides = columnOverrides(sourceColumnMap);
  return overrides?.size ? Object.fromEntries(overrides) : null;
}

/**
 * A stable key for the effective contents of a user column map: maps with
 * the same normalized mappings get the same key, and null or empty maps get
 * ''.
 *
 * @param {Object} [sourceColumnMap] - Optional additional column mappings from user
 * @returns {string} Key describing the mappings
 */
export function columnMapKey(sourceColumnMap = null) {
  const overrides = columnOverrides(sourceColumnMap);
  if (!overrides?.size) return '';
  return JSON.stringify([...overrides.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

// Bound on remembered header renames, so a standardizer fed rows with
// unbounded distinct keys cannot grow without limit.
const MAX_REMEMBERED_COLUMNS = 4096;

/**
 * Create a row standardizer that resolves each distinct column name once.
 *
 * Use it when standardizing many rows that share headers, such as the rows of
 * one CSV file: the result is the same as calling `standardizeColumns` on
 * each row, without re-normalizing every header for every row.
 *
 * @param {Object} [sourceColumnMap] - Optional additional column mappings from user
 * @returns {function(Object): Object} Function mapping a row to a row with standardized column names
 */
export function createColumnStandardizer(sourceColumnMap = null) {
  const lookup = columnLookup(sourceColumnMap);
  const renames = new Map();
  const mapColumn = (col) => {
    if (renames.has(col)) return renames.get(col);
    const key = normalizeFieldName(col);
    const mapped = lookup[key] || key;
    if (renames.size < MAX_REMEMBERED_COLUMNS) renames.set(col, mapped);
    return mapped;
  };
  return (row) => renameRow(row, mapColumn);
}

/**
 * Standardize column names in a row object using the baselode data model
 * @param {Object} row - The row object with arbitrary column names
 * @param {Object} [columnMap] - Optional column map to use (defaults to DEFAULT_COLUMN_MAP)
 * @param {Object} [sourceColumnMap] - Optional additional column mappings from user
 * @returns {Object} - The row object with standardized column names
 */
export function standardizeColumns(row, columnMap = null, sourceColumnMap = null) {
  const lookup = columnLookup(sourceColumnMap);
  return renameRow(row, (col) => {
    const key = normalizeFieldName(col);
    return lookup[key] || key;
  });
}

/**
 * Standardize an array of rows (e.g., from CSV parsing)
 * @param {Array<Object>} rows - Array of row objects
 * @param {Object} [columnMap] - Optional column map to use
 * @param {Object} [sourceColumnMap] - Optional additional column mappings from user
 * @returns {Array<Object>} - Array of rows with standardized column names
 */
export function standardizeRowArray(rows, columnMap = null, sourceColumnMap = null) {
  return rows.map(createColumnStandardizer(sourceColumnMap));
}
