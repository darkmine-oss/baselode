/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { useCallback, useState } from 'react';
import {
  describeBaselodeToolUiEvent,
  BaselodeStripLogToolUI,
  BaselodeStripLogGridToolUI,
  Baselode3DSceneToolUI,
  BaselodeScatterPlotToolUI,
  BaselodeHistogramPlotToolUI,
  BaselodeBoxPlotToolUI,
  BaselodeViolinPlotToolUI,
  BaselodeTernaryPlotToolUI,
  BaselodeMapToolUI,
} from 'baselode/tool-ui';
import 'baselode/tool-ui/style.css';
import './ChatHelpers.css';

// Surface sample rows that an assistant might emit from a database
// query — `surface_sample_type` is the categorical axis the analytics
// ToolUI components colour by.
const SURFACE_SAMPLES = [
  { sample_id: 'GS001', surface_sample_type: 'rock_chip',       Au_ppm: 0.05, Cu_ppm: 142, Zn_ppm: 88,  Pb_ppm: 12  },
  { sample_id: 'GS002', surface_sample_type: 'rock_chip',       Au_ppm: 0.18, Cu_ppm: 320, Zn_ppm: 110, Pb_ppm: 28  },
  { sample_id: 'GS003', surface_sample_type: 'rock_chip',       Au_ppm: 1.42, Cu_ppm: 980, Zn_ppm: 65,  Pb_ppm: 540 },
  { sample_id: 'GS004', surface_sample_type: 'rock_chip',       Au_ppm: 0.62, Cu_ppm: 410, Zn_ppm: 240, Pb_ppm: 75  },
  { sample_id: 'GS005', surface_sample_type: 'rock_chip',       Au_ppm: 2.85, Cu_ppm: 1240, Zn_ppm: 38, Pb_ppm: 880 },
  { sample_id: 'GS006', surface_sample_type: 'stream_sediment', Au_ppm: 0.02, Cu_ppm: 38,  Zn_ppm: 64,  Pb_ppm: 8   },
  { sample_id: 'GS007', surface_sample_type: 'stream_sediment', Au_ppm: 0.06, Cu_ppm: 52,  Zn_ppm: 90,  Pb_ppm: 14  },
  { sample_id: 'GS008', surface_sample_type: 'stream_sediment', Au_ppm: 0.31, Cu_ppm: 96,  Zn_ppm: 140, Pb_ppm: 35  },
  { sample_id: 'GS009', surface_sample_type: 'stream_sediment', Au_ppm: 0.04, Cu_ppm: 41,  Zn_ppm: 72,  Pb_ppm: 11  },
  { sample_id: 'GS010', surface_sample_type: 'soil',            Au_ppm: 0.008, Cu_ppm: 22, Zn_ppm: 48,  Pb_ppm: 6   },
  { sample_id: 'GS011', surface_sample_type: 'soil',            Au_ppm: 0.012, Cu_ppm: 28, Zn_ppm: 55,  Pb_ppm: 9   },
  { sample_id: 'GS012', surface_sample_type: 'soil',            Au_ppm: 0.045, Cu_ppm: 67, Zn_ppm: 92,  Pb_ppm: 23  },
  { sample_id: 'GS013', surface_sample_type: 'soil',            Au_ppm: 0.005, Cu_ppm: 18, Zn_ppm: 42,  Pb_ppm: 4   },
  { sample_id: 'GS014', surface_sample_type: 'outcrop',         Au_ppm: 0.42, Cu_ppm: 540, Zn_ppm: 28,  Pb_ppm: 180 },
  { sample_id: 'GS015', surface_sample_type: 'outcrop',         Au_ppm: 0.95, Cu_ppm: 720, Zn_ppm: 32,  Pb_ppm: 350 },
];

// --- Example data -----------------------------------------------------------
// The Tool UI components are designed to render structured assistant results
// inside a chat conversation. The data below stands in for what a backend
// tool call would emit.

// A single multi-element assay hole: Au / Cu numeric tracks plus a categorical
// lithology track. Units are supplied explicitly through `propertyMeta`.
const ASSAY_HOLE = {
  id: 'BLDD-CHAT-001',
  points: [
    { from: 0, to: 12, Au: 0.03, Cu: 88, lithology: 'SAP' },
    { from: 12, to: 24, Au: 0.07, Cu: 142, lithology: 'SAP' },
    { from: 24, to: 36, Au: 0.21, Cu: 210, lithology: 'CLAY' },
    { from: 36, to: 48, Au: 0.58, Cu: 365, lithology: 'BAS' },
    { from: 48, to: 60, Au: 1.42, Cu: 880, lithology: 'BAS' },
    { from: 60, to: 72, Au: 2.05, Cu: 1240, lithology: 'BAS' },
    { from: 72, to: 84, Au: 0.96, Cu: 540, lithology: 'GRN' },
    { from: 84, to: 96, Au: 0.34, Cu: 198, lithology: 'GRN' },
    { from: 96, to: 108, Au: 0.11, Cu: 96, lithology: 'GRN' },
  ],
};

const ASSAY_PROPERTY_META = {
  Au: { unit: 'ppm', sourceAttribute: 'Au_ppb' },
  Cu: { unit: 'ppm', sourceAttribute: 'Cu_ppm' },
};

// A single-analyte hole that carries per-row unit metadata in the
// `analysis_uom` / `analyte_attribute` columns — rendered with
// `deriveMetaFromRows` so the Tool UI infers the label without a meta map.
const DERIVED_HOLE = {
  id: 'BLDD-CHAT-002',
  points: [
    { from: 0, to: 10, Au: 0.05, analyte_attribute: 'Au_ppb', analysis_uom: 'ppm' },
    { from: 10, to: 20, Au: 0.18, analyte_attribute: 'Au_ppb', analysis_uom: 'ppm' },
    { from: 20, to: 30, Au: 0.74, analyte_attribute: 'Au_ppb', analysis_uom: 'ppm' },
    { from: 30, to: 40, Au: 1.93, analyte_attribute: 'Au_ppb', analysis_uom: 'ppm' },
    { from: 40, to: 50, Au: 0.42, analyte_attribute: 'Au_ppb', analysis_uom: 'ppm' },
  ],
};

// Build a straight desurveyed drillhole for the 3D scene.
function buildSceneHole(id, originX, originY, azimuthDeg, dipDeg, length, step) {
  const az = (azimuthDeg * Math.PI) / 180;
  const dip = (dipDeg * Math.PI) / 180;
  const points = [];
  for (let md = 0; md <= length; md += step) {
    const horizontal = md * Math.cos(dip);
    points.push({
      x: originX + horizontal * Math.sin(az),
      y: originY + horizontal * Math.cos(az),
      z: -md * Math.sin(dip),
      md,
    });
  }
  return { id, points };
}

const SCENE_HOLES = [
  buildSceneHole('BLDD-CHAT-001', 0, 0, 90, 60, 180, 15),
  buildSceneHole('BLDD-CHAT-002', 60, 20, 90, 65, 200, 15),
  buildSceneHole('BLDD-CHAT-003', 120, -10, 90, 55, 160, 15),
];

// --- Mock chat scaffolding --------------------------------------------------

function ChatMessage({ role, children }) {
  const isUser = role === 'user';
  return (
    <div className={`chat-msg chat-msg--${role}`}>
      {!isUser && <div className="chat-avatar chat-avatar--assistant">B</div>}
      <div className={`chat-bubble chat-bubble--${role}`}>{children}</div>
      {isUser && <div className="chat-avatar chat-avatar--user">You</div>}
    </div>
  );
}

// Props kept outside the component, so logging an event (which re-renders
// the page) never hands the widgets new objects: the 3D scene would reload
// and refit its camera, and charts would redraw.
const SCENE_DRILLHOLES = { holes: SCENE_HOLES };
const SCENE_CAMERA = { fitToBounds: true };
const LOG_BOTH_AXES = { x: true, y: true };
const ASSAY_PROPERTY_OPTIONS = ['Au', 'Cu', 'lithology'];
const ASSAY_TRACKS = [
  { id: 'grade', property: 'Au', displayType: 'numeric', chartType: 'markers+line' },
  { id: 'lith', property: 'lithology', displayType: 'categorical', chartType: 'categorical', showLegend: true },
];
const DERIVED_TRACKS = [
  { id: 'au', property: 'Au', displayType: 'numeric', chartType: 'bar' },
];

// Three holes along a section, for the multi-hole strip log: the mineralised
// basalt sits deeper to the east, and BLDD-CHAT-012 was not assayed for Cu.
const SECTION_LITHOLOGY = ['SAP', 'CLAY', 'BAS', 'BAS', 'GRN', 'GRN'];
function sectionHole(id, depth, offset, withCu = true) {
  const points = [];
  for (let from = 0; from < depth; from += 6) {
    const unit = SECTION_LITHOLOGY[Math.min(Math.floor((from + 4 - offset) / 20), SECTION_LITHOLOGY.length - 1)] ?? 'SAP';
    const grade = unit === 'BAS' ? 0.8 + 1.2 * Math.abs(Math.sin(from / 7)) : 0.05 + 0.1 * Math.abs(Math.cos(from / 5));
    const row = { from, to: Math.min(from + 6, depth), Au: Number(grade.toFixed(2)), lithology: from < offset ? 'SAP' : unit };
    if (withCu) row.Cu = Math.round(grade * 520 + 40);
    points.push(row);
  }
  return { id, points };
}
const SECTION_HOLES = [
  sectionHole('BLDD-CHAT-010', 96, 0),
  { ...sectionHole('BLDD-CHAT-011', 120, 14), label: 'BLDD-CHAT-011 (centre)' },
  sectionHole('BLDD-CHAT-012', 132, 28, false),
];
const SECTION_TRACKS = [
  { id: 'au', property: 'Au', displayType: 'numeric', chartType: 'bar', colorBy: 'lithology' },
  { id: 'assays', property: 'Au', displayType: 'numeric', chartType: 'multi-line', multiProps: ['Au', 'Cu'] },
  { id: 'lith', property: 'lithology', displayType: 'categorical', chartType: 'categorical' },
];

// Collars on a made-up prospect, in MGA zone 51 (GDA94) eastings and
// northings: an RC grid, with the three section holes drilled as inclined
// diamond holes along its centre line.
const PROSPECT_ORIGIN = [384200, 6612400];
const PROSPECT_COLLARS = [];
for (let row = 0; row < 4; row += 1) {
  for (let column = 0; column < 5; column += 1) {
    const grade = 0.1 + 2.4 * Math.exp(-((column - 2.2) ** 2 + (row - 1.5) ** 2) / 2.5);
    PROSPECT_COLLARS.push({
      id: `BLRC-${String(row * 5 + column + 1).padStart(3, '0')}`,
      x: PROSPECT_ORIGIN[0] + column * 80 + (row % 2) * 40,
      y: PROSPECT_ORIGIN[1] + row * 80,
      type: 'RC',
      depth: 60 + ((row + column) % 3) * 12,
      max_au_ppm: Number(grade.toFixed(2)),
    });
  }
}
const SECTION_COLLARS = SECTION_HOLES.map((hole, index) => ({
  id: hole.id,
  x: PROSPECT_ORIGIN[0] + 60 + index * 120,
  y: PROSPECT_ORIGIN[1] + 120,
  type: 'DD',
  depth: hole.points.at(-1).to,
  max_au_ppm: Math.max(...hole.points.map((point) => point.Au)),
}));
const MAP_COLLARS = [...PROSPECT_COLLARS, ...SECTION_COLLARS];
// The diamond holes dip 60° towards the north-east.
const MAP_TRACES = SECTION_COLLARS.map((collar) => ({
  type: 'Feature',
  id: collar.id,
  geometry: {
    type: 'LineString',
    coordinates: [0, 0.5, 1].map((share) => {
      const reach = collar.depth * Math.cos(Math.PI / 3) * share;
      return [collar.x + reach * Math.SQRT1_2, collar.y + reach * Math.SQRT1_2];
    }),
  },
  properties: { type: 'DD trace' },
}));
// The tenement the prospect sits in.
const [EAST, NORTH] = PROSPECT_ORIGIN;
const MAP_TENEMENT = {
  type: 'Feature',
  id: 'E 51/1234',
  geometry: {
    type: 'Polygon',
    coordinates: [[
      [EAST - 120, NORTH - 120], [EAST + 520, NORTH - 160], [EAST + 560, NORTH + 380],
      [EAST - 80, NORTH + 420], [EAST - 120, NORTH - 120],
    ]],
  },
  properties: { type: 'Tenement', holder: 'Section A Pty Ltd' },
};
const MAP_DATA = {
  type: 'FeatureCollection',
  features: [
    MAP_TENEMENT,
    ...MAP_TRACES,
    ...MAP_COLLARS.map(({ id, x, y, ...properties }) => ({
      type: 'Feature', id, geometry: { type: 'Point', coordinates: [x, y] }, properties,
    })),
  ],
};

const MAX_EVENTS = 5;

/**
 * Callback props that log each interaction as the sentence an app would send
 * back to the model (describeBaselodeToolUiEvent).
 */
function useEventLog() {
  const [events, setEvents] = useState([]);
  const handler = useCallback((type, kind) => (payload) => {
    const text = describeBaselodeToolUiEvent({ type, kind, payload });
    if (!text) return;
    setEvents((current) => [{ id: `${Date.now()}-${Math.random()}`, text }, ...current].slice(0, MAX_EVENTS));
  }, []);
  return { events, handler };
}

function chartEvents(handler, kind) {
  return {
    onPointClick: handler('point-click', kind),
    onSelectionChange: handler('selection-change', kind),
  };
}

function ChatHelpers() {
  const { events, handler } = useEventLog();
  return (
    <div className="chat-helpers-container">
      <div className="chat-helpers-header">
        <h1>Chat Helpers</h1>
        <p className="chat-helpers-subtitle">
          A mock assistant conversation showing each Baselode Tool UI rendered
          from structured tool results.
        </p>
      </div>

      <div className="chat-window">
        <ChatMessage role="user">
          Show me the assay strip log for hole BLDD-CHAT-001.
        </ChatMessage>

        <ChatMessage role="assistant">
          <p>
            Here is the strip log for <strong>BLDD-CHAT-001</strong>. Use the
            property selector to switch between Au, Cu and lithology — the unit
            travels with the label.
          </p>
          <div className="chat-tool">
            <BaselodeStripLogToolUI
              onIntervalClick={handler('interval-click', 'strip-log')}
              id="chat-strip-log-assay"
              title="Assay strip log"
              hole={ASSAY_HOLE}
              propertyOptions={ASSAY_PROPERTY_OPTIONS}
              propertyMeta={ASSAY_PROPERTY_META}
              allowPropertySelection
              allowChartTypeSelection
              tracks={ASSAY_TRACKS}
            />
          </div>
        </ChatMessage>

        <ChatMessage role="user">
          Colour the Au bars by lithology, and add Au and Cu together.
        </ChatMessage>

        <ChatMessage role="assistant">
          <p>
            Each lithology keeps one colour in every track, and each plot has
            its own legend under it. Click a category or an assay to hide
            it.
          </p>
          <div className="chat-tool">
            <BaselodeStripLogToolUI
              id="chat-strip-log-legend"
              title="Assay strip log"
              hole={ASSAY_HOLE}
              propertyOptions={['Au', 'Cu', 'lithology']}
              propertyMeta={ASSAY_PROPERTY_META}
              allowPropertySelection
              allowChartTypeSelection
              tracks={[
                { id: 'grade', property: 'Au', displayType: 'numeric', chartType: 'bar', colorBy: 'lithology' },
                { id: 'lith', property: 'lithology', displayType: 'categorical', chartType: 'categorical' },
                { id: 'assays', property: 'Au', displayType: 'numeric', chartType: 'multi-line', multiProps: ['Au', 'Cu'] },
              ]}
            />
          </div>
        </ChatMessage>

        <ChatMessage role="user">
          What about BLDD-CHAT-002? The rows already carry their units.
        </ChatMessage>

        <ChatMessage role="assistant">
          <p>
            BLDD-CHAT-002 ships <code>analysis_uom</code> and{' '}
            <code>analyte_attribute</code> on every row, so{' '}
            <code>deriveMetaFromRows</code> infers <strong>Au (ppm, source:
            Au_ppb)</strong> with no explicit metadata map.
          </p>
          <div className="chat-tool">
            <BaselodeStripLogToolUI
              onIntervalClick={handler('interval-click', 'strip-log')}
              id="chat-strip-log-derived"
              title="Strip log"
              hole={DERIVED_HOLE}
              deriveMetaFromRows
              tracks={DERIVED_TRACKS}
            />
          </div>
        </ChatMessage>

        <ChatMessage role="user">
          Compare the three holes on the section side by side.
        </ChatMessage>

        <ChatMessage role="assistant">
          <p>
            Here are BLDD-CHAT-010 to 012 on one depth axis, with the same
            tracks. Zoom any hole and they all follow; change a track and every
            hole changes. BLDD-CHAT-012 was not assayed for Cu, so its assay
            track shows Au alone.
          </p>
          <div className="chat-tool">
            <BaselodeStripLogGridToolUI
              onIntervalClick={handler('interval-click', 'strip-log-grid')}
              onDepthRangeChange={handler('depth-range-change', 'strip-log-grid')}
              id="chat-strip-log-grid"
              title="Section A"
              holes={SECTION_HOLES}
              propertyMeta={ASSAY_PROPERTY_META}
              allowPropertySelection
              tracks={SECTION_TRACKS}
            />
          </div>
        </ChatMessage>

        <ChatMessage role="user">Where are these holes on the prospect?</ChatMessage>

        <ChatMessage role="assistant">
          <p>
            Here are the prospect's {MAP_COLLARS.length} collars on satellite
            imagery inside their tenement, coloured by their best Au assay. The
            three diamond holes on the section are drawn with their traces. Point
            at a collar, trace or the tenement for its details, click it to tell
            the assistant, and use the scroll wheel to zoom.
          </p>
          <div className="chat-tool">
            <BaselodeMapToolUI
              id="chat-map"
              title="Collars, Section A prospect"
              subtitle="MGA zone 51 (GDA94)"
              data={MAP_DATA}
              crs="EPSG:28351"
              colorBy="max_au_ppm"
              onFeatureClick={handler('feature-click', 'map')}
            />
          </div>
        </ChatMessage>

        <ChatMessage role="user">Now show those holes in 3D.</ChatMessage>

        <ChatMessage role="assistant">
          <p>
            Here are the three holes desurveyed in a 3D scene. Drag to orbit,
            scroll to zoom.
          </p>
          <div className="chat-tool">
            <Baselode3DSceneToolUI
              id="chat-3d-scene"
              title="Drillhole scene"
              subtitle="3 holes"
              height={460}
              drillholes={SCENE_DRILLHOLES}
              camera={SCENE_CAMERA}
              onHoleClick={handler('hole-click', '3d-scene')}
              onStructureClick={handler('structure-click', '3d-scene')}
              onBlockClick={handler('block-click', '3d-scene')}
            />
          </div>
        </ChatMessage>

        <ChatMessage role="user">
          I pulled 15 surface samples on the project boundary — can you check
          Au vs Cu and see how the sample types separate?
        </ChatMessage>

        <ChatMessage role="assistant">
          <p>
            Rock chips trend high-grade NE, soils sit at the low corner, and
            stream sediments fall in between — see for yourself. Coloured by
            <code> surface_sample_type</code>; the colour palette cycles
            <code> BASELODE_COLORWAY</code> because no built-in map covers
            sample types.
          </p>
          <div className="chat-tool">
            <BaselodeScatterPlotToolUI
              id="chat-analytics-scatter"
              rows={SURFACE_SAMPLES}
              xProp="Au_ppm"
              yProp="Cu_ppm"
              colorBy="surface_sample_type"
              log={LOG_BOTH_AXES}
              height={380}
              showModeBar
              {...chartEvents(handler, 'scatter-plot')}
            />
          </div>
        </ChatMessage>

        <ChatMessage role="user">What does the Au distribution look like per sample type?</ChatMessage>

        <ChatMessage role="assistant">
          <p>
            Histogram and box plot side-by-side. Rock chips and outcrop samples
            sit well above the soil baseline.
          </p>
          <div className="chat-tool">
            <BaselodeHistogramPlotToolUI
              id="chat-analytics-histogram"
              rows={SURFACE_SAMPLES}
              prop="Au_ppm"
              groupBy="surface_sample_type"
              log
              bins={15}
              height={320}
              showModeBar
              {...chartEvents(handler, 'histogram-plot')}
            />
          </div>
          <div className="chat-tool">
            <BaselodeBoxPlotToolUI
              id="chat-analytics-box"
              rows={SURFACE_SAMPLES}
              prop="Au_ppm"
              groupBy="surface_sample_type"
              log
              height={320}
              showModeBar
              onPointClick={handler('point-click', 'box-plot')}
            />
          </div>
        </ChatMessage>

        <ChatMessage role="user">Show the shape of Cu by sample type too.</ChatMessage>

        <ChatMessage role="assistant">
          <p>
            Violin shows the density profile — outcrops have a long tail,
            soils cluster tight.
          </p>
          <div className="chat-tool">
            <BaselodeViolinPlotToolUI
              id="chat-analytics-violin"
              rows={SURFACE_SAMPLES}
              prop="Cu_ppm"
              groupBy="surface_sample_type"
              log
              height={340}
              showModeBar
              onPointClick={handler('point-click', 'violin-plot')}
            />
          </div>
        </ChatMessage>

        <ChatMessage role="user">Plot Cu / Pb / Zn as a ternary so we can read the base-metal mix.</ChatMessage>

        <ChatMessage role="assistant">
          <p>
            Plotly normalises each row's three components to 100, so you read
            it as relative proportions of the base metals.
          </p>
          <div className="chat-tool">
            <BaselodeTernaryPlotToolUI
              id="chat-analytics-ternary"
              rows={SURFACE_SAMPLES}
              aProp="Cu_ppm"
              bProp="Pb_ppm"
              cProp="Zn_ppm"
              colorBy="surface_sample_type"
              height={460}
              showModeBar
              {...chartEvents(handler, 'ternary-plot')}
            />
          </div>
        </ChatMessage>
      </div>

      <aside className="chat-events" aria-live="polite">
        <h2 className="chat-events__title">What the app would tell the model</h2>
        {events.length ? (
          <ol className="chat-events__list">
            {events.map((event) => <li key={event.id}>{event.text}</li>)}
          </ol>
        ) : (
          <p className="chat-events__empty">
            Click a drillhole in the 3D scene, a point or bar in a chart, or a
            strip-log interval. The scatter plot's mode bar has box and lasso select.
          </p>
        )}
      </aside>
    </div>
  );
}

export default ChatHelpers;
