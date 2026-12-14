/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
// The JS data model and column metadata follow the contract generated from
// Python (`python -m baselode.datamodel.regen_schemas`).
import { describe, expect, it } from 'vitest';

import schemasDoc from '../src/data/baselode_schemas.json';
import * as datamodel from '../src/data/datamodel.js';
import {
  CHART_OPTIONS, COMMENT_COLUMN_NAMES, HIDDEN_COLUMNS, classifyColumns,
} from '../src/data/columnMeta.js';
import { loadGeology, standardizeColumns } from '../src/data/datasetLoader.js';
import { parseAssayHoleIdsWithAssaysFromRows } from '../src/data/assayLoader.js';
import { createColumnStandardizer } from '../src/data/keying.js';

const MODELS = {
  drill_collar: 'BASELODE_DATA_MODEL_DRILL_COLLAR',
  drill_survey: 'BASELODE_DATA_MODEL_DRILL_SURVEY',
  structural_point: 'BASELODE_DATA_MODEL_STRUCTURAL_POINT',
  drill_assay: 'BASELODE_DATA_MODEL_DRILL_ASSAY',
  drill_geology: 'BASELODE_DATA_MODEL_DRILL_GEOLOGY',
  geophysics: 'BASELODE_DATA_MODEL_GEOPHYSICS',
  surface_sample: 'BASELODE_DATA_MODEL_SURFACE_SAMPLE',
  block: 'BASELODE_DATA_MODEL_BLOCK',
};

describe('column contract shared with Python', () => {
  it('covers every generated table, and each JS model has the same columns', () => {
    expect(Object.keys(MODELS).sort()).toEqual(Object.keys(schemasDoc.schemas).sort());
    for (const [table, name] of Object.entries(MODELS)) {
      expect(Object.keys(datamodel[name]).sort(), name).toEqual(Object.keys(schemasDoc.schemas[table].properties).sort());
    }
  });

  it('takes aliases, hidden and comment columns and chart options from the contract', () => {
    const { columns } = schemasDoc;
    expect(datamodel.DEFAULT_COLUMN_MAP).toEqual(columns.column_map);
    expect([...HIDDEN_COLUMNS].sort()).toEqual(columns.hidden_columns);
    expect([...COMMENT_COLUMN_NAMES].sort()).toEqual(columns.comment_column_names);
    expect(CHART_OPTIONS).toEqual(columns.chart_options);
  });

  it('maps geology comment columns to comments, with no geology_description', () => {
    expect(datamodel.GEOLOGY_DESCRIPTION).toBeUndefined();
    expect(schemasDoc.columns.column_map.geology_description).toBeUndefined();
    const [row] = standardizeColumns([{ HoleID: 'A', Geology_Description: 'fresh basalt', STR: 45, Dec: 1.5 }]);
    expect(row).toMatchObject({ hole_id: 'A', comments: 'fresh basalt', strike: 45, declination: 1.5 });
  });

  it('keeps the first populated value when several columns map to comments', () => {
    const rows = standardizeColumns([
      { Description: 'Joint', StructComment: null },
      { StructComment: 'Vein', Description: '' },
      { Comment: undefined, GeologyDescription: 'Basalt', comments: 'later' },
      { Description: null, StructComment: '' },
    ]);
    // `comments` is an earlier alias than `geologydescription`, so it wins;
    // with no value anywhere, the highest-priority column (StructComment) is kept.
    expect(rows.map((row) => row.comments)).toEqual(['Joint', 'Vein', 'later', '']);
  });

  it('prefers the earlier alias, whatever the column order, and skips blank text', () => {
    const rows = standardizeColumns([
      { description: 'Band', geology_description: 'FG' },
      { Description: '   ', GeologyComment: 'Fresh granite' },
    ]);
    expect(rows.map((row) => row.comments)).toEqual(['FG', 'Fresh granite']);
  });

  it('coalesces in the cached standardizer once colliding headers appear', () => {
    const standardize = createColumnStandardizer();
    expect(standardize({ HoleID: 'A', Description: 'Band' })).toEqual({ hole_id: 'A', comments: 'Band' });
    expect(standardize({ HoleID: 'B', Description: 'Band', geology_description: 'FG' })).toEqual({ hole_id: 'B', comments: 'FG' });
    expect(standardize({ HoleID: 'C', Description: 'Band' })).toEqual({ hole_id: 'C', comments: 'Band' });
  });

  it('ranks aliases as Python does: spelling, explicit mappings, repeated aliases', () => {
    expect(standardizeColumns([{ 'Hole ID': 'A', HoleID: 'B' }])[0].hole_id).toBe('B');
    expect(standardizeColumns([{ hole_type: 'RC', Kind: 'DD' }], null, { Kind: 'hole_type' })[0].hole_type).toBe('DD');
    expect(standardizeColumns([{ company_id: 'X', companyid: 'Y' }])[0].project_id).toBe('Y');
  });

  it('ranks an explicit mapping by its source spelling', () => {
    expect(standardizeColumns([{ hole_id: 'A', 'Hole ID': 'B' }], null, { 'Hole ID': 'hole_id' })[0].hole_id).toBe('B');
  });

  it('coalesces a collision first seen partway through a later row', () => {
    const standardize = createColumnStandardizer();
    standardize({ Description: 'd', Comment: 'c' });
    expect(standardize({ hole_id: 'A', HoleID: '' }).hole_id).toBe('A');
    expect(standardize({ hole_id: 'A', HoleID: '' }).hole_id).toBe('A');
  });

  it('still coalesces after the header cache is full', () => {
    const standardize = createColumnStandardizer();
    for (let i = 0; i < 4100; i += 1) standardize({ [`col_${i}`]: i });
    expect(standardize({ hole_id: 'A', HoleID: null }).hole_id).toBe('A');
  });

  it('gives a user column mapping priority over the default aliases', () => {
    const [row] = standardizeColumns([{ comment: 'default', Notes: 'mine' }], null, { notes: 'comments' });
    expect(row.comments).toBe('mine');
  });

  it('does not count a comment-only interval as an assay result', () => {
    const holes = parseAssayHoleIdsWithAssaysFromRows([{ HoleId: 'A', From: 0, To: 10, Comment: 'Not sampled' }]);
    expect(holes).toEqual([]);
  });

  it('keeps geology comments when only model columns are kept', async () => {
    const rows = await loadGeology([{ HoleID: 'A', From: 0, To: 10, Lith1: 'FG', GeologyComment: 'Fresh granite' }], { keepAll: false });
    expect(rows[0]).toMatchObject({ hole_id: 'A', geology_code: 'FG', comments: 'Fresh granite' });
  });

  it('still classifies a raw geology_description column as comments', () => {
    const { byType } = classifyColumns([{ geology_description: 'Fresh granite' }]);
    expect(byType.geology_description).toBe('comment');
  });

  it('hides merge and source bookkeeping columns from strip logs', () => {
    const { byType: types } = classifyColumns([{ _source: 'a.csv', companyholeid_x: 'H1', companyholeid_y: 'H1', cu: 1.2 }]);
    expect(types._source).toBe('hidden');
    expect(types.companyholeid_x).toBe('hidden');
    expect(types.companyholeid_y).toBe('hidden');
    expect(types.cu).toBe('numeric');
  });
});
