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

const csvFile = () => new File([CSV], 'assays.csv', { type: 'text/csv' });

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

  it('does not map headers that name Object.prototype members', () => {
    expect(standardizeColumns({ constructor: 1, toString: 2 })).toEqual({ constructor: 1, tostring: 2 });
    expect(createColumnStandardizer()({ constructor: 1 })).toEqual({ constructor: 1 });
  });
});
