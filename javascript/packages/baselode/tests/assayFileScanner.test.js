/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import Papa from 'papaparse';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  parseAssayHole,
  parseAssayHoleFromRows,
  parseAssayHoleIds,
  parseAssayHoleIdsFromRows,
  parseAssayHoleIdsWithAssays,
  parseAssayHoleIdsWithAssaysFromRows,
  parseAssaysCSV,
} from '../src/data/assayLoader.js';
import { createColumnStandardizer, standardizeColumns, standardizeRowArray } from '../src/data/keying.js';

const CSV = [
  'Hole ID,From,To,Au_ppm,Lith',
  'DH1,0,1,0.5,BIF',
  'DH2,0,2,,',
  'DH1,1,2,1.5,BIF',
  'DH3,5,6,0.2,SH',
  'DH2,2,3,0.7,',
  'DH3,4,5,0.1,SH',
].join('\n');

const realPapaParse = Papa.parse.bind(Papa);
const ROWS = Papa.parse(CSV, { header: true, dynamicTyping: true, skipEmptyLines: true }).data;

// Node has no FileReader; Papa streams File objects through one.
const savedFileReader = globalThis.FileReader;
beforeAll(() => {
  globalThis.FileReader = class {
    readAsText(blob) {
      blob.text().then(
        (result) => { this.result = result; this.onload?.({ target: { result } }); },
        (error) => this.onerror?.({ target: { error } }),
      );
    }
  };
});
afterAll(() => { globalThis.FileReader = savedFileReader; });

let parseSpy;
beforeEach(() => {
  parseSpy?.mockRestore();
  parseSpy = vi.spyOn(Papa, 'parse');
});

const csvFile = (text = CSV) => new File([text], 'assays.csv', { type: 'text/csv' });

describe('File-based assay parsers', () => {
  it('reads the file once for hole requests made together', async () => {
    const file = csvFile();
    const holes = await Promise.all(['DH1', 'DH3', 'DH9'].map((id) => parseAssayHole(file, id)));
    expect(parseSpy).toHaveBeenCalledTimes(1);
    expect(holes[0]).toEqual(parseAssayHoleFromRows(ROWS, 'DH1'));
    expect(holes[1]).toEqual(parseAssayHoleFromRows(ROWS, 'DH3'));
    expect(holes[1].points.map((p) => p.z)).toEqual([4, 5, 5, 6]);
    expect(holes[2]).toBeNull();
  });

  it('does not collect hole IDs for a hole read', async () => {
    const file = csvFile();
    await parseAssayHole(file, 'DH1');
    await parseAssayHoleIds(file);
    expect(parseSpy).toHaveBeenCalledTimes(2);
  });

  it('reads a one-shot stream at once', async () => {
    const { PassThrough } = await import('node:stream');
    const stream = new PassThrough();
    const ids = parseAssayHoleIds(stream);
    stream.end(CSV);
    expect(await ids).toEqual(['DH1', 'DH2', 'DH3']);
  });

  it('shares a pass between metadata and hole requests, then remembers the hole ids', async () => {
    const file = csvFile();
    const [withAssays, hole] = await Promise.all([parseAssayHoleIdsWithAssays(file), parseAssayHole(file, 'DH2')]);
    expect(parseSpy).toHaveBeenCalledTimes(1);
    // DH2's first row has no assay values, so it is listed after DH3.
    expect(withAssays).toEqual(parseAssayHoleIdsWithAssaysFromRows(ROWS));
    expect(withAssays.map((h) => h.holeId)).toEqual(['DH1', 'DH3', 'DH2']);
    expect(hole).toEqual(parseAssayHoleFromRows(ROWS, 'DH2'));

    const ids = await parseAssayHoleIds(file);
    expect(ids).toEqual(['DH1', 'DH2', 'DH3']);
    ids.push('changed');
    withAssays[0].holeId = 'changed';
    expect(await parseAssayHoleIds(file)).toEqual(['DH1', 'DH2', 'DH3']);
    expect(await parseAssayHoleIdsWithAssays(file)).toEqual(parseAssayHoleIdsWithAssaysFromRows(ROWS));
    expect(parseSpy).toHaveBeenCalledTimes(1);
  });

  it('serves a request made during a pass from the next pass', async () => {
    const file = csvFile();
    const first = parseAssayHole(file, 'DH1');
    await Promise.resolve();
    await Promise.resolve();
    expect(parseSpy).toHaveBeenCalledTimes(1);
    const second = parseAssayHole(file, 'DH3');
    const third = parseAssayHole(file, 'DH2');
    const holes = await Promise.all([first, second, third]);
    expect(parseSpy).toHaveBeenCalledTimes(2);
    expect(holes.map((h) => h.id)).toEqual(['DH1', 'DH3', 'DH2']);
  });

  it('keeps passes for different column maps apart', async () => {
    const file = csvFile();
    const map = { Lith: 'rock' };
    const [plain, mapped] = await Promise.all([parseAssayHole(file, 'DH1'), parseAssayHole(file, 'DH1', null, map)]);
    expect(parseSpy).toHaveBeenCalledTimes(2);
    expect(plain.points[0].lith).toBe('BIF');
    expect(mapped.points[0].rock).toBe('BIF');
    expect(mapped).toEqual(parseAssayHoleFromRows(ROWS, 'DH1', null, map));
  });

  it('shares passes between equal column maps and follows a changed map', async () => {
    const file = csvFile();
    const map = { Lith: 'rock' };
    const [a, b] = await Promise.all([
      parseAssayHole(file, 'DH1', null, map),
      parseAssayHole(file, 'DH1', null, { lith: 'Rock' }),
    ]);
    expect(parseSpy).toHaveBeenCalledTimes(1);
    expect(a).toEqual(b);

    map.Lith = 'unit';
    const [ids, hole] = await Promise.all([parseAssayHoleIds(file, map), parseAssayHole(file, 'DH1', null, map)]);
    expect(parseSpy).toHaveBeenCalledTimes(2);
    expect(ids).toEqual(['DH1', 'DH2', 'DH3']);
    expect(hole.points[0].unit).toBe('BIF');

    const renamedId = { 'Hole ID': 'other', Lith: 'hole_id' };
    expect(await parseAssayHoleIds(file, renamedId)).toEqual(parseAssayHoleIdsFromRows(ROWS, renamedId));
    expect(await parseAssayHoleIds(file, renamedId)).toContain('BIF');
  });

  it('does not read the file again for a metadata request queued behind its pass', async () => {
    const file = csvFile();
    const first = parseAssayHoleIdsWithAssays(file);
    await Promise.resolve();
    await Promise.resolve();
    const ids = parseAssayHoleIds(file);
    await expect(ids).resolves.toEqual(['DH1', 'DH2', 'DH3']);
    await first;
    expect(parseSpy).toHaveBeenCalledTimes(1);
  });

  it('answers a metadata request made during a pass from that pass', async () => {
    const file = csvFile();
    const first = parseAssayHole(file, 'DH1');
    parseAssayHoleIdsWithAssays(file);
    await Promise.resolve();
    await Promise.resolve();
    expect(parseSpy).toHaveBeenCalledTimes(1);
    // The next pass (for DH3) fails; the hole IDs come from the running one.
    parseSpy.mockImplementationOnce((_input, config) => config.error(new Error('second pass failed')));
    const later = parseAssayHole(file, 'DH3');
    const ids = parseAssayHoleIds(file);
    await expect(ids).resolves.toEqual(['DH1', 'DH2', 'DH3']);
    await expect(first).resolves.toEqual(parseAssayHoleFromRows(ROWS, 'DH1'));
    await expect(later).rejects.toThrow('parseAssayHole: second pass failed');
    expect(parseSpy).toHaveBeenCalledTimes(2);
  });

  it('reads CSV text without collecting hole IDs nobody asked for', async () => {
    const hole = await parseAssayHole(CSV, 'DH3');
    expect(hole).toEqual(parseAssayHoleFromRows(ROWS, 'DH3'));
    expect(await parseAssayHoleIds(CSV)).toEqual(['DH1', 'DH2', 'DH3']);
  });

  it('classifies CSV text with the non-value fields current when asked', async () => {
    const { ASSAY_NON_VALUE_FIELDS } = await import('../src/data/assayFieldSets.js');
    const text = 'hole_id,from,to,lab_id\nDH1,0,1,L1\n';
    const before = parseAssayHoleIdsWithAssays(text);
    ASSAY_NON_VALUE_FIELDS.add('lab_id');
    try {
      const after = parseAssayHoleIdsWithAssays(text);
      expect(await before).toEqual([{ holeId: 'DH1' }]);
      expect(await after).toEqual([]);
    } finally {
      ASSAY_NON_VALUE_FIELDS.delete('lab_id');
    }
  });

  it('rebuilds the assay hole IDs when the non-value fields change', async () => {
    const { ASSAY_NON_VALUE_FIELDS } = await import('../src/data/assayFieldSets.js');
    const file = new File(['hole_id,from,to,lab_id,au\nDH1,0,1,L1,\nDH2,0,1,L2,0.5\n'], 'lab.csv');
    expect((await parseAssayHoleIdsWithAssays(file)).map((h) => h.holeId)).toEqual(['DH1', 'DH2']);
    ASSAY_NON_VALUE_FIELDS.add('lab_id');
    try {
      expect((await parseAssayHoleIdsWithAssays(file)).map((h) => h.holeId)).toEqual(['DH2']);
    } finally {
      ASSAY_NON_VALUE_FIELDS.delete('lab_id');
    }
    expect((await parseAssayHoleIdsWithAssays(file)).map((h) => h.holeId)).toEqual(['DH1', 'DH2']);
  });

  it('classifies a whole pass with the non-value fields it started with', async () => {
    const { ASSAY_NON_VALUE_FIELDS } = await import('../src/data/assayFieldSets.js');
    const file = new File(['hole_id,from,to,lab_id,au\nDH1,0,1,L1,\nDH2,0,1,L2,\n'], 'lab.csv');
    // Mark lab_id as a non-value after the pass has read its first row.
    parseSpy.mockImplementationOnce((input, config) => realPapaParse(input, {
      ...config,
      step: (results, parser) => {
        config.step(results, parser);
        ASSAY_NON_VALUE_FIELDS.add('lab_id');
      },
    }));
    try {
      expect((await parseAssayHoleIdsWithAssays(file)).map((h) => h.holeId)).toEqual(['DH1', 'DH2']);
      // Under the new policy, the cached list is rebuilt.
      expect(await parseAssayHoleIdsWithAssays(file)).toEqual([]);
    } finally {
      ASSAY_NON_VALUE_FIELDS.delete('lab_id');
    }
    expect(parseSpy).toHaveBeenCalledTimes(2);
  });

  it('gives concurrent requests for one hole independent values', async () => {
    const file = new File(['hole_id,from,to,sampled\nDH1,0,1,2024-01-02T00:00:00Z\n'], 'dated.csv');
    const [a, b] = await Promise.all([parseAssayHole(file, 'DH1'), parseAssayHole(file, 'DH1')]);
    expect(parseSpy).toHaveBeenCalledTimes(1);
    expect(a.points[0].sampled).toBeInstanceOf(Date);
    expect(a).toEqual(b);
    a.points[0].sampled.setUTCFullYear(1999);
    expect(b.points[0].sampled.getUTCFullYear()).toBe(2024);
  });

  it('reports a failed pass with context and reads the file again next time', async () => {
    const file = csvFile();
    parseSpy.mockImplementationOnce((_input, config) => config.error(new Error('read failed')));
    await expect(parseAssayHole(file, 'DH1')).rejects.toThrow('parseAssayHole: read failed');
    await expect(parseAssayHoleIds(file)).resolves.toEqual(['DH1', 'DH2', 'DH3']);
    await expect(parseAssayHole(file, 'DH1')).resolves.toEqual(parseAssayHoleFromRows(ROWS, 'DH1'));
  });

  it('rejects a blank hole id without reading the file', async () => {
    await expect(parseAssayHole(csvFile(), '  ')).rejects.toThrow('parseAssayHole: Missing hole id');
    expect(parseSpy).not.toHaveBeenCalled();
  });

  it('parses a whole file as before', async () => {
    const { holes } = await parseAssaysCSV(csvFile());
    expect(holes.map((h) => h.id)).toEqual(['DH1', 'DH2', 'DH3']);
    expect(holes[2].points.map((p) => p.from)).toEqual([4, 4, 5, 5]);
  });
});

describe('column standardizers', () => {
  const rows = [
    { 'Hole ID': 'A', From: 0, 'To ': 1, 'Au PPM': 2 },
    { 'Hole ID': 'B', From: 1, 'To ': 2, 'Au PPM': 3, Extra: 'x' },
  ];

  it('matches standardizeColumns row for row', () => {
    const standardize = createColumnStandardizer();
    for (const row of rows) expect(standardize(row)).toEqual(standardizeColumns(row));
    const map = { extra: 'Note Text', 'Au PPM': 'gold' };
    const mapped = createColumnStandardizer(map);
    for (const row of rows) expect(mapped(row)).toEqual(standardizeColumns(row, null, map));
    expect(mapped(rows[1])).toMatchObject({ gold: 3, note_text: 'x' });
    expect(standardizeRowArray(rows, null, map)).toEqual(rows.map((row) => standardizeColumns(row, null, map)));
  });

  it('renames unusual headers exactly as standardizeColumns does', async () => {
    const { createColumnStandardizer, standardizeColumns } = await import('../src/data/keying.js');
    const row = { Constructor: 'ACME', __PROTO__: 1.5, toString: 'x', Hole_ID: 'A' };
    const standardize = createColumnStandardizer({ Drill: 'hole_id' });
    const a = standardize(row);
    const b = standardizeColumns(row, null, { Drill: 'hole_id' });
    expect(Object.keys(a)).toEqual(Object.keys(b));
    expect(Object.getPrototypeOf(a)).toBe(Object.getPrototypeOf(b));
  });

  it('keeps using the column map it was given after the caller changes it', async () => {
    const file = csvFile(CSV.replace('Hole ID', 'Drill'));
    const target = ['hole_id'];
    const map = { drill: target };
    await expect(parseAssayHoleIds(file, map)).resolves.toEqual(['DH1', 'DH2', 'DH3']);
    target[0] = 'other';
    const hole = await parseAssayHole(file, 'DH1', null, { drill: 'hole_id' });
    expect(hole?.id ?? hole?.holeId).toBe('DH1');
    expect(parseSpy).toHaveBeenCalledTimes(2);
  });

  it('rejects, rather than throws, on an uncoercible hole ID', () => {
    let result;
    expect(() => { result = parseAssayHole(csvFile(), Symbol('x')); }).not.toThrow();
    return expect(result).rejects.toThrow();
  });

  it('classifies a metadata request under the non-value fields at request time', async () => {
    const { ASSAY_NON_VALUE_FIELDS } = await import('../src/data/assayFieldSets.js');
    const file = csvFile();
    const first = parseAssayHoleIdsWithAssays(file);
    ASSAY_NON_VALUE_FIELDS.add('au_ppm');
    try {
      const second = parseAssayHoleIdsWithAssays(file);
      expect((await first).map(({ holeId }) => holeId)).toEqual(['DH1', 'DH3', 'DH2']);
      // DH2's only value is Au.
      expect((await second).map(({ holeId }) => holeId)).toEqual(['DH1', 'DH3']);
    } finally {
      ASSAY_NON_VALUE_FIELDS.delete('au_ppm');
    }
  });

  it('rejects, rather than throws, on an invalid column map', () => {
    const bad = { drill: { toString: null } };
    let result;
    expect(() => { result = parseAssayHoleIds('Drill\nDH1\n', bad); }).not.toThrow();
    return expect(result).rejects.toThrow();
  });

  it('keys column maps by their normalized contents', async () => {
    const { columnMapKey } = await import('../src/data/keying.js');
    expect(columnMapKey(null)).toBe('');
    expect(columnMapKey({})).toBe('');
    expect(columnMapKey({ 'Au PPM': 'Gold', Lith: 'rock' })).toBe(columnMapKey({ lith: 'Rock', 'au ppm': 'gold' }));
    expect(columnMapKey({ Lith: 'rock' })).not.toBe(columnMapKey({ Lith: 'unit' }));
  });
});
