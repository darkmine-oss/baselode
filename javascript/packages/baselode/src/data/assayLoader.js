/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import Papa from 'papaparse';
import { ASSAY_NON_VALUE_FIELDS } from './assayFieldSets.js';
import { columnMapKey, createColumnStandardizer, snapshotColumnMap } from './keying.js';
import { withDataErrorContext } from './dataErrorUtils.js';
import { HOLE_ID, FROM, TO, PROJECT_ID } from './datamodel.js';

/**
 * Extract hole ID from a normalized row
 * @private
 * @param {Object} row - Normalized row object
 * @returns {{holeId: string}} Object containing hole ID
 */
function extractIdFields(row) {
  const holeId = row[HOLE_ID];
  return { holeId };
}

/**
 * Extract and validate assay interval data from a row
 * @private
 * @param {Object} row - Normalized row object
 * @returns {Object|null} Interval object or null if invalid
 */
function extractInterval(row) {
  const holeIdRaw = row[HOLE_ID];
  const holeId = holeIdRaw !== undefined ? `${holeIdRaw}`.trim() : '';
  if (!holeId) return null;

  const project = row[PROJECT_ID] || row.project || row.project_code;
  const from = Number(row[FROM]);
  const to = Number(row[TO]);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return null;

  return {
    ...row,
    holeId,
    project,
    from,
    to
  };
}

/**
 * Convert array of intervals to a hole object with points
 * @private
 * @param {string} holeId - Hole identifier
 * @param {Array<Object>} intervals - Array of interval objects
 * @returns {{id: string, project: string, points: Array<Object>}} Hole object
 */
function intervalsToHole(holeId, intervals) {
  const sorted = [...intervals].sort((a, b) => a.from - b.from);
  const points = [];
  sorted.forEach((iv) => {
    const { from, to, project, ...rest } = iv;
    const pointData = {
      z: from,
      from,
      to,
      [HOLE_ID]: holeId,
      [PROJECT_ID]: project,
      ...rest
    };
    points.push(pointData);
    points.push({ ...pointData, z: to });
  });
  return { id: holeId, project: sorted[0]?.project, points };
}

function addHoleId(holeIds, row) {
  const holeId = row[HOLE_ID];
  if (holeId !== undefined && `${holeId}`.trim() !== '') {
    holeIds.add(`${holeId}`.trim());
  }
}

function addHoleWithAssays(byHole, row, nonValueFields = ASSAY_NON_VALUE_FIELDS) {
  if (!hasAssayValue(row, nonValueFields)) return;
  const { holeId } = extractIdFields(row);
  if (holeId === undefined || `${holeId}`.trim() === '') return;
  const key = `${holeId}`.trim();
  if (!byHole.has(key)) byHole.set(key, { holeId: key });
}

function addInterval(byHole, row, wantedHoleIds = null) {
  const interval = extractInterval(row);
  if (!interval || (wantedHoleIds !== null && !wantedHoleIds.has(interval.holeId))) return;
  if (!byHole.has(interval.holeId)) byHole.set(interval.holeId, []);
  byHole.get(interval.holeId).push(interval);
}

function holesFromIntervals(byHole) {
  return Array.from(byHole.entries()).map(
    ([holeId, intervals]) => intervalsToHole(holeId, intervals),
  );
}

/**
 * Extract unique hole IDs from already-parsed assay rows.
 *
 * @param {Array<Object>} rows - Parsed assay row objects
 * @param {Object|null} sourceColumnMap - Optional column name mappings
 * @returns {Array<string>} Unique hole IDs in source order
 */
export function parseAssayHoleIdsFromRows(rows, sourceColumnMap = null) {
  const holeIds = new Set();
  const standardize = createColumnStandardizer(sourceColumnMap);
  for (const row of rows || []) addHoleId(holeIds, standardize(row));
  return Array.from(holeIds);
}

/**
 * Extract hole IDs with assay values from already-parsed rows.
 *
 * @param {Array<Object>} rows - Parsed assay row objects
 * @param {Object|null} sourceColumnMap - Optional column name mappings
 * @returns {Array<{holeId: string}>} Hole IDs with assay data
 */
export function parseAssayHoleIdsWithAssaysFromRows(rows, sourceColumnMap = null) {
  const byHole = new Map();
  const standardize = createColumnStandardizer(sourceColumnMap);
  for (const row of rows || []) addHoleWithAssays(byHole, standardize(row));
  return Array.from(byHole.values());
}

/**
 * Parse one hole from already-parsed assay rows.
 *
 * @param {Array<Object>} rows - Parsed assay row objects
 * @param {string} holeId - Hole identifier to extract
 * @param {Object|null} config - Reserved for backwards-compatible call shapes
 * @param {Object|null} sourceColumnMap - Optional column name mappings
 * @returns {Object|null} Hole object or null when no intervals match
 */
export function parseAssayHoleFromRows(
  rows,
  holeId,
  config = null,
  sourceColumnMap = null,
) {
  const wanted = `${holeId}`.trim();
  if (!wanted) throw withDataErrorContext('parseAssayHoleFromRows', new Error('Missing hole id'));
  const byHole = new Map();
  const standardize = createColumnStandardizer(sourceColumnMap);
  const wantedHoleIds = new Set([wanted]);
  for (const row of rows || []) addInterval(byHole, standardize(row), wantedHoleIds);
  const intervals = byHole.get(wanted);
  return intervals?.length ? intervalsToHole(wanted, intervals) : null;
}

/**
 * Parse all holes from already-parsed assay rows.
 *
 * @param {Array<Object>} rows - Parsed assay row objects
 * @param {Object|null} config - Reserved for backwards-compatible call shapes
 * @param {Object|null} sourceColumnMap - Optional column name mappings
 * @returns {{holes: Array<Object>}} Parsed assay holes
 */
export function parseAssaysFromRows(rows, config = null, sourceColumnMap = null) {
  const byHole = new Map();
  const standardize = createColumnStandardizer(sourceColumnMap);
  for (const row of rows || []) addInterval(byHole, standardize(row));
  return { holes: holesFromIntervals(byHole) };
}

/**
 * Check if a row has at least one non-null assay value
 * @private
 * @param {Object} row - Normalized row object
 * @returns {boolean} True if row contains assay data
 */
function hasAssayValue(row, nonValueFields = ASSAY_NON_VALUE_FIELDS) {
  return Object.entries(row || {}).some(([k, v]) => {
    if (nonValueFields.has(k)) return false;
    if (v === undefined || v === null) return false;
    if (typeof v === 'string' && v.trim() === '') return false;
    return true;
  });
}

const PAPA_ASSAY_OPTIONS = {
  header: true,
  dynamicTyping: true,
  skipEmptyLines: true,
};

/**
 * Reads one assay file for the File-based parsers.
 *
 * A parse of a large assay file takes seconds, and keeping its rows would
 * cost many times the file size in memory, so rows are not cached. Instead:
 * - Requests made before a parse starts share it: the hole IDs and the
 *   intervals of every requested hole come from one pass over the file. A
 *   strip-log grid asking for four holes at once reads the file once.
 *   Requests made while a parse is running share the next one.
 * - The hole ID lists, which are small, are kept after the first parse, so
 *   later metadata requests do not read the file.
 * A scanner reads with a snapshot of the column map it was created for, so
 * later changes to the caller's object do not mix mappings.
 * @private
 */
// Hole IDs "with assays" depend on which fields count as non-values; that
// set is exported and can change, so cached metadata records the policy it
// was built with.
/** A copy of `value` that does not share storage with the string it came from. */
function detachedString(value) {
  return JSON.parse(JSON.stringify(value));
}

function nonValuePolicyKey(fields = ASSAY_NON_VALUE_FIELDS) {
  return JSON.stringify([...fields].sort());
}

class AssayFileScanner {
  /**
   * @param {*} file - CSV source
   * @param {Object|null} columnMap - Normalized column map snapshot
   *   (snapshotColumnMap), shared with the cache key
   * @param {boolean} cacheable - Whether the scanner is remembered
   */
  constructor(file, columnMap, cacheable) {
    this.file = file;
    this.sourceColumnMap = columnMap;
    // Whether this scanner is remembered for its source, so metadata
    // collected in a pass can serve later requests.
    this.cacheable = cacheable;
    this.metadata = null;
    // The running pass that collects metadata, with the policy it uses.
    this.metadataPass = null;
    this.metadataPassPolicy = null;
    this.next = null;
    this.running = Promise.resolve();
  }

  _currentMetadata(policy = nonValuePolicyKey()) {
    return this.metadata?.policy === policy ? this.metadata : null;
  }

  /**
   * @param {'holeIds'|'holeIdsWithAssays'} list - The ID list wanted
   * @returns {Promise<string[]>}
   */
  readMetadata(list) {
    // Rows are classified against the non-value fields as they are when
    // the request is made.
    const nonValueFields = new Set(ASSAY_NON_VALUE_FIELDS);
    const policy = nonValuePolicyKey(nonValueFields);
    const metadata = this._currentMetadata(policy);
    if (metadata) return Promise.resolve(metadata[list]);
    // A pass already collecting metadata under this policy answers it,
    // without waiting for passes queued after it.
    if (this.metadataPass && this.metadataPassPolicy === policy) {
      return this.metadataPass.then((result) => result.metadata[list]);
    }
    return this._enqueue(null, list, { nonValueFields, policy }).then((result) => result.metadata[list]);
  }

  /**
   * @returns {Promise<Array<Object>|undefined>} Intervals of the hole, in file
   * order. Each caller gets its own copy of parsed values, as when every
   * request read the file itself (dynamic typing can produce Date objects).
   */
  readHoleIntervals(holeId) {
    return this._enqueue(holeId).then((result) => {
      const intervals = result.intervalsByHole.get(holeId);
      if (!intervals || !result.handedOut) return intervals;
      if (!result.handedOut.has(holeId)) {
        result.handedOut.add(holeId);
        return intervals;
      }
      return structuredClone(intervals);
    });
  }

  /**
   * @param {string|null} holeId - Hole wanted, or null for a metadata list
   * @param {string|null} list - Metadata list wanted
   * @param {{nonValueFields: Set<string>, policy: string}|null} classify -
   *   Non-value policy of a metadata request
   */
  _enqueue(holeId, list = null, classify = null) {
    if (!this.cacheable) {
      // One-off sources cannot share a pass: read now.
      const batch = {
        wanted: new Set(holeId === null ? [] : [holeId]),
        lists: new Set(holeId === null ? [list] : []),
        classify,
      };
      return this._scan(batch);
    }
    let batch = this.next;
    // Metadata requests share a pass only under the same policy.
    if (batch && classify && batch.classify && batch.classify.policy !== classify.policy) batch = null;
    if (!batch) {
      batch = { wanted: new Set(), lists: new Set(), classify: null };
      this.next = batch;
      batch.promise = this.running.then(() => {
        if (this.next === batch) this.next = null;
        // A metadata request queued behind the pass that produced it.
        const metadata = batch.classify && this._currentMetadata(batch.classify.policy);
        if (!batch.wanted.size && metadata) {
          return { metadata, intervalsByHole: new Map(), handedOut: null };
        }
        return this._scan(batch);
      });
      // Sequence passes without keeping the last one's intervals alive.
      this.running = batch.promise.then(() => {}, () => {});
    }
    if (classify && !batch.classify) batch.classify = classify;
    if (holeId === null) batch.lists.add(list);
    else batch.wanted.add(holeId);
    return batch.promise;
  }

  _scan(batch) {
    const { wanted } = batch;
    // Classify rows against the policy captured with the metadata request.
    const nonValueFields = batch.classify?.nonValueFields ?? new Set(ASSAY_NON_VALUE_FIELDS);
    const policy = batch.classify?.policy ?? nonValuePolicyKey(nonValueFields);
    const cached = this._currentMetadata(policy);
    // Hole IDs are collected only when asked for (a hole read stays
    // proportional to its intervals). A remembered source then collects both
    // lists for later requests; a one-off source only the lists asked for.
    const lists = this.cacheable && batch.lists.size ? new Set(['holeIds', 'holeIdsWithAssays']) : batch.lists;
    const needMetadata = !cached && lists.size > 0;
    const collectIds = needMetadata && lists.has('holeIds');
    const collectWithAssays = needMetadata && lists.has('holeIdsWithAssays');
    const holeIds = new Set();
    const withAssays = new Map();
    const intervalsByHole = new Map();
    const standardize = createColumnStandardizer(this.sourceColumnMap);
    // Collected IDs get their own storage as they are found: parsed strings
    // can be slices of whole CSV chunks, which keeping them would hold on to.
    const ownCopies = new Map();
    const own = (id) => {
      let copy = ownCopies.get(id);
      if (copy === undefined) {
        copy = detachedString(id);
        // Keyed by the copy too: keying by `id` would keep its chunk alive.
        ownCopies.set(copy, copy);
      }
      return copy;
    };
    const pass = new Promise((resolve, reject) => {
      Papa.parse(this.file, {
        ...PAPA_ASSAY_OPTIONS,
        step: (results) => {
          const row = standardize(results.data);
          if (collectIds || collectWithAssays) {
            const raw = row[HOLE_ID];
            const id = raw === undefined ? '' : `${raw}`.trim();
            if (id !== '') {
              if (collectIds && !holeIds.has(id)) holeIds.add(own(id));
              if (collectWithAssays && !withAssays.has(id) && hasAssayValue(row, nonValueFields)) {
                withAssays.set(own(id), true);
              }
            }
          }
          if (wanted.size) addInterval(intervalsByHole, row, wanted);
        },
        complete: () => {
          let metadata = cached;
          if (needMetadata) {
            metadata = {
              holeIds: collectIds ? Array.from(holeIds) : null,
              holeIdsWithAssays: collectWithAssays ? Array.from(withAssays.keys()) : null,
              policy,
            };
            // Only complete metadata of a remembered source is kept.
            if (this.cacheable) this.metadata = metadata;
          }
          resolve({ metadata, intervalsByHole, handedOut: new Set() });
        },
        error: reject,
      });
    });
    if (needMetadata && this.cacheable) {
      this.metadataPass = pass;
      this.metadataPassPolicy = policy;
      const clear = () => {
        if (this.metadataPass === pass) {
          this.metadataPass = null;
          this.metadataPassPolicy = null;
        }
      };
      pass.then(clear, clear);
    }
    return pass;
  }
}

const scannersBySource = new WeakMap();
// Distinct column maps remembered per file; the least recently used is
// dropped beyond this.
const MAX_COLUMN_MAPS_PER_FILE = 8;

function assayFileScanner(file, sourceColumnMap) {
  // Normalized once: the cache key and every pass use the same mappings.
  const columnMap = snapshotColumnMap(sourceColumnMap);
  // Only File and Blob inputs can be read again, so only they are remembered
  // and share passes. Text and one-shot streams are read at once.
  if (typeof Blob === 'undefined' || !(file instanceof Blob)) {
    return new AssayFileScanner(file, columnMap, false);
  }
  let byColumnMap = scannersBySource.get(file);
  if (!byColumnMap) {
    byColumnMap = new Map();
    scannersBySource.set(file, byColumnMap);
  }
  // Keyed by the mappings' contents, so equal maps share passes and a
  // changed map gets its own.
  const key = columnMapKey(columnMap);
  let scanner = byColumnMap.get(key);
  if (scanner) {
    byColumnMap.delete(key);
  } else {
    scanner = new AssayFileScanner(file, columnMap, true);
    if (byColumnMap.size >= MAX_COLUMN_MAPS_PER_FILE) {
      byColumnMap.delete(byColumnMap.keys().next().value);
    }
  }
  byColumnMap.set(key, scanner);
  return scanner;
}

// Runs a scanner request so that setup errors (such as an invalid column
// map) reject the returned promise rather than throwing.
function scanWith(file, sourceColumnMap, request) {
  return new Promise((resolve) => {
    resolve(request(assayFileScanner(file, sourceColumnMap)));
  });
}

function withContext(context) {
  return (error) => {
    throw withDataErrorContext(context, error);
  };
}

/**
 * Parse assay CSV to extract unique hole IDs (quick pass, no interval data).
 *
 * Shares a pass over the file with other requests for the same file made at
 * the same time, and remembers the result for the file.
 *
 * @param {File|Blob} file - Assay CSV file
 * @param {Object|null} sourceColumnMap - Optional column name mappings
 * @returns {Promise<Array<string>>} Array of unique hole IDs
 */
export function parseAssayHoleIds(file, sourceColumnMap = null) {
  return scanWith(file, sourceColumnMap, (scanner) => scanner.readMetadata('holeIds'))
    .then((holeIds) => [...holeIds], withContext('parseAssayHoleIds'));
}

/**
 * Parse assay CSV to extract hole IDs that have at least one assay value (quick pass).
 *
 * Shares a pass over the file with other requests for the same file made at
 * the same time, and remembers the result for the file.
 *
 * @param {File|Blob} file - Assay CSV file
 * @param {Object|null} sourceColumnMap - Optional column name mappings
 * @returns {Promise<Array<{holeId: string}>>} Array of objects with hole IDs that have assay data
 */
export function parseAssayHoleIdsWithAssays(file, sourceColumnMap = null) {
  return scanWith(file, sourceColumnMap, (scanner) => scanner.readMetadata('holeIdsWithAssays'))
    .then((holeIds) => holeIds.map((holeId) => ({ holeId })), withContext('parseAssayHoleIdsWithAssays'));
}

/**
 * Parse assay CSV for a single hole's intervals.
 *
 * Requests for several holes of the same file made at the same time (for
 * example one per strip-log track) share one pass over the file.
 *
 * @param {File|Blob} file - Assay CSV file
 * @param {string} holeId - Hole identifier to extract
 * @param {Object|null} config - Optional configuration (unused, for backwards compatibility)
 * @param {Object|null} sourceColumnMap - Optional column name mappings
 * @returns {Promise<Object|null>} Hole object with intervals or null if not found
 */
export function parseAssayHole(file, holeId, config = null, sourceColumnMap = null) {
  let wanted;
  // Inside the promise, so an uncoercible hole ID rejects as on main.
  return new Promise((resolve, reject) => {
    wanted = `${holeId}`.trim();
    if (!wanted) {
      reject(withDataErrorContext('parseAssayHole', new Error('Missing hole id')));
      return;
    }
    resolve(scanWith(file, sourceColumnMap, (scanner) => scanner.readHoleIntervals(wanted)).then(
      (intervals) => (intervals?.length ? intervalsToHole(wanted, intervals) : null),
      withContext('parseAssayHole'),
    ));
  });
}

/**
 * Parse complete assay CSV file with all holes and intervals (eager load)
 * @param {File|Blob} file - Assay CSV file
 * @param {Object|null} config - Optional configuration (unused, for backwards compatibility)
 * @param {Object|null} sourceColumnMap - Optional column name mappings
 * @returns {Promise<{holes: Array<Object>}>} Object containing array of all holes with intervals
 */
export function parseAssaysCSV(file, config = null, sourceColumnMap = null) {
  return new Promise((resolve, reject) => {
    const byHole = new Map();
    const standardize = createColumnStandardizer(sourceColumnMap);
    Papa.parse(file, {
      ...PAPA_ASSAY_OPTIONS,
      step: (results) => addInterval(byHole, standardize(results.data)),
      complete: () => resolve({ holes: holesFromIntervals(byHole) }),
      error: (error) => reject(withDataErrorContext('parseAssaysCSV', error))
    });
  });
}
