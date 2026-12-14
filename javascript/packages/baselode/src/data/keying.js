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

// Priority of a source column among columns mapping to the same name, lower
// first: your own mappings, then unmapped names, then default aliases in list
// order. Ranks use the source spelling (spaces kept), as Python does.
function columnRanker(sourceColumnMap) {
  const spell = (name) => String(name ?? '').trim().toLowerCase();
  const explicit = new Set(
    Object.entries(sourceColumnMap ?? {})
      .filter(([rawName, expectedName]) => rawName != null && expectedName != null)
      .map(([rawName]) => spell(rawName)),
  );
  return (col) => {
    const spelled = spell(col);
    if (explicit.has(spelled)) return -2;
    if (Object.hasOwn(_COLUMN_RANK, spelled)) return _COLUMN_RANK[spelled];
    const name = normalizeFieldName(col);
    return Object.hasOwn(_COLUMN_RANK, name) ? _COLUMN_RANK[name] : -1;
  };
}

function isMissingValue(value) {
  return value === undefined || value === null || Number.isNaN(value) || (typeof value === 'string' && value.trim() === '');
}

function renameRow(row, mapColumn) {
  const renamed = {};
  for (const col of Object.keys(row)) renamed[mapColumn(col)] = row[col];
  return renamed;
}

// Rename in one pass, and where several columns map to one name keep the
// value of the highest-priority column that has one (blank text counts as
// missing); with no value anywhere, the highest-priority column's. Ties keep
// the earlier column. Matches Python's standardize_columns.
// `shared(key)` says whether more than one header can map to `key`; other
// names are copied without bookkeeping.
function renameRowCoalescing(row, mapColumn, rankColumn, shared = () => true) {
  const renamed = {};
  let ranks = null;
  for (const col of Object.keys(row)) {
    const key = mapColumn(col);
    const value = row[col];
    if (!shared(key)) {
      renamed[key] = value;
      continue;
    }
    const rank = rankColumn(col);
    ranks ??= new Map();
    // A name first shared by a header seen in this row was copied above
    // without its rank: redo the row tracking every name.
    if (!ranks.has(key) && Object.hasOwn(renamed, key)) return renameRowCoalescing(row, mapColumn, rankColumn);
    if (!ranks.has(key)) {
      renamed[key] = value;
      ranks.set(key, rank);
      continue;
    }
    const current = renamed[key];
    const better = rank < ranks.get(key);
    const take = isMissingValue(current) ? (!isMissingValue(value) || better) : (!isMissingValue(value) && better);
    if (take) {
      renamed[key] = value;
      ranks.set(key, rank);
    }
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
  const ranks = new Map();
  // Set once two different headers have mapped to one name (or the header
  // cache is full); until then no row can have colliding columns and the
  // plain rename is enough.
  const sourcesPerName = new Map();
  let mayCollide = false;
  const mapColumn = (col) => {
    if (renames.has(col)) return renames.get(col);
    const key = normalizeFieldName(col);
    const mapped = lookup[key] || key;
    if (renames.size < MAX_REMEMBERED_COLUMNS) {
      const sources = (sourcesPerName.get(mapped) ?? 0) + 1;
      if (sources > 1) mayCollide = true;
      renames.set(col, mapped);
      sourcesPerName.set(mapped, sources);
    } else {
      mayCollide = true;
    }
    return mapped;
  };
  const cachedRank = (col) => {
    if (ranks.has(col)) return ranks.get(col);
    const rank = rankColumn(col);
    if (ranks.size < MAX_REMEMBERED_COLUMNS) ranks.set(col, rank);
    return rank;
  };
  // Once the cache is full, unrecorded headers may share any name.
  const shared = (key) => renames.size >= MAX_REMEMBERED_COLUMNS || (sourcesPerName.get(key) ?? 0) > 1;
  return (row) => {
    if (mayCollide) return renameRowCoalescing(row, mapColumn, cachedRank, shared);
    const renamed = renameRow(row, mapColumn);
    return mayCollide ? renameRowCoalescing(row, mapColumn, cachedRank, shared) : renamed;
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
