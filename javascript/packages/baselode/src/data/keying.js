/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { _COLUMN_LOOKUP, _COLUMN_RANK, DEFAULT_COLUMN_MAP, HOLE_ID } from './datamodel.js';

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

// Priority of a source column among columns mapping to the same name: user
// mappings and unmapped names first, then default aliases in list order.
function columnRanker(sourceColumnMap) {
  const overrides = columnOverrides(sourceColumnMap);
  return (col) => {
    const name = normalizeFieldName(col);
    return !overrides?.has(name) && Object.hasOwn(_COLUMN_RANK, name) ? _COLUMN_RANK[name] : -1;
  };
}

function isMissingValue(value) {
  return value === undefined || value === null || Number.isNaN(value) || (typeof value === 'string' && value.trim() === '');
}

// When several source columns map to one name, the highest-priority one
// holding a value wins (blank strings count as missing), as in the Python
// standardize_columns.
function renameRow(row, mapColumn) {
  const renamed = {};
  for (const col of Object.keys(row)) renamed[mapColumn(col)] = row[col];
  return renamed;
}

// Like renameRow, but checks for two columns mapping to one name.
function renameRowCoalescing(row, mapColumn, rankColumn) {
  const renamed = {};
  const cols = Object.keys(row);
  for (const col of cols) {
    const key = mapColumn(col);
    // `in` also sees inherited names such as "constructor"; those rare
    // columns just take the slower path below, which handles them the same.
    if (key in renamed) return renameCollidingRow(row, cols, mapColumn, rankColumn);
    renamed[key] = row[col];
  }
  return renamed;
}

function renameCollidingRow(row, cols, mapColumn, rankColumn) {
  const groups = new Map();
  cols.forEach((col, index) => {
    const key = mapColumn(col);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ rank: rankColumn(col), index, value: row[col] });
  });
  const renamed = {};
  for (const [key, group] of groups) {
    group.sort((a, b) => a.rank - b.rank || a.index - b.index);
    renamed[key] = (group.find((entry) => !isMissingValue(entry.value)) ?? group[0]).value;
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
  const rankColumn = columnRanker(sourceColumnMap);
  const renames = new Map();
  // Set once two different headers have mapped to one name; until then no
  // row can have colliding columns and the plain rename is enough.
  const sourcesPerName = new Map();
  let mayCollide = false;
  const mapColumn = (col) => {
    if (renames.has(col)) return renames.get(col);
    const key = normalizeFieldName(col);
    const mapped = lookup[key] || key;
    const sources = (sourcesPerName.get(mapped) ?? 0) + 1;
    if (sources > 1) mayCollide = true;
    if (renames.size < MAX_REMEMBERED_COLUMNS) {
      renames.set(col, mapped);
      sourcesPerName.set(mapped, sources);
    }
    return mapped;
  };
  return (row) => {
    const renamed = renameRow(row, mapColumn);
    return mayCollide ? renameRowCoalescing(row, mapColumn, rankColumn) : renamed;
  };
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
  return renameRowCoalescing(row, (col) => {
    const key = normalizeFieldName(col);
    return lookup[key] || key;
  }, columnRanker(sourceColumnMap));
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
