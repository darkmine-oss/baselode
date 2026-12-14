/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Baselode3DScene,
  Baselode3DControls,
  Baselode3DHud,
  SectionHelper,
  SliceHelper,
  parseDrillholesCSV,
  parseSurveyCSV,
  minimumCurvatureDesurvey,
  classifyColumns,
  COMMODITY_COLOURS,
  MULTI_SERIES_COLORWAY,
} from 'baselode';
import { useTheme } from '../context/ThemeContext.jsx';
import 'baselode/style.css';
import proj4 from 'proj4';
import './Drillhole.css';
import {
  loadDemoPrecomputedDesurveyFile,
  loadDemoSurveyCsvText,
} from '../data/demoGswaData.js';
import { createPortal } from 'react-dom';
import { useDemoData } from '../context/DemoDataContext.jsx';

const MAX_SCENE_HOLES = 500;
const SCALE_MODES = [
  { value: 'quantile', label: 'Quantile bins' },
  { value: 'linear', label: 'Linear' },
  { value: 'log', label: 'Log' },
];
// FOV stops from nearly-orthographic to full perspective
const FOV_STEPS = [1, 4, 8, 14, 21, 28];
const CAMERA_CACHE_KEY = 'baselode-drillhole-camera-v1';

function Drillhole() {
  const containerRef = useRef(null);
  const sceneRef = useRef(null);
  const renderedHolesRef = useRef(null);
  const restoredCameraRef = useRef(false);
  const zoomSliderPrevRef = useRef(50);
  const sectionRef = useRef(null);
  const sliceRef = useRef(null);

  const { collars, assayState, structureRows, geologyHoles } = useDemoData();

  const [holes, setHoles] = useState(null);
  const [selectedHole, setSelectedHole] = useState(null);
  const [controlMode, setControlMode] = useState('orbit');
  const [error, setError] = useState('');
  const [desurveyMs, setDesurveyMs] = useState(null);
  const [colorByVariable, setColorByVariable] = useState('None');
  const [precomputedAttempted, setPrecomputedAttempted] = useState(false);
  const [usingPrecomputed, setUsingPrecomputed] = useState(false);
  const [showStructuralDiscs, setShowStructuralDiscs] = useState(true);
  const [showStripLogs, setShowStripLogs] = useState(false);
  const { theme } = useTheme();
  // The scene background follows the app theme; the toggle still overrides it.
  const [darkBackground, setDarkBackground] = useState(theme === 'dark');
  useEffect(() => { setDarkBackground(theme === 'dark'); }, [theme]);
  const [perspectiveLevel, setPerspectiveLevel] = useState(FOV_STEPS.length - 1);
  const [sectionAxis, setSectionAxis] = useState(null);
  const [sectionPosition, setSectionPosition] = useState(0);
  const [sliceAxis, setSliceAxis] = useState(null);
  const [slicePosition, setSlicePosition] = useState(0);
  const [sliceWidth, setSliceWidth] = useState(50);
  const [sceneInstance, setSceneInstance] = useState(null);
  const [legend, setLegend] = useState(null);
  const [scaleMode, setScaleMode] = useState('quantile');
  const [continuous, setContinuous] = useState(false);
  const [projection, setProjection] = useState('perspective');
  const [showGrid, setShowGrid] = useState(true);
  const [showExtent, setShowExtent] = useState(false);
  const [showLabels, setShowLabels] = useState(true);
  const [showCollars, setShowCollars] = useState(true);
  const [fog, setFog] = useState(false);
  const [radiusScale, setRadiusScale] = useState(1);
  const [constantWidth, setConstantWidth] = useState(false);
  const [lodEnabled, setLodEnabled] = useState(true);
  const [filterText, setFilterText] = useState('');
  const baseRadiusRef = useRef(1);
  const colorOptionsRef = useRef(null);
  const filterTextRef = useRef('');
  filterTextRef.current = filterText;

  const assayVariables = useMemo(() => {
    const numeric = (assayState?.numericProps || []).filter(Boolean);
    return ['__HAS_ASSAY__', ...numeric];
  }, [assayState]);

  const geologyCategories = useMemo(() => {
    if (!geologyHoles?.length) return [];
    return classifyColumns(geologyHoles.flatMap((h) => h.points || [])).categoricalCols;
  }, [geologyHoles]);

  const overviewPaths = useMemo(() => (holes || []).map((hole) => {
    const points = hole.points || [];
    const stride = Math.max(1, Math.ceil(points.length / 100));
    return points.filter((_, index) => index % stride === 0).map((point) => ({ x: Number(point.x), y: Number(point.y) }));
  }), [holes]);

  const isCategorical = useMemo(
    () => geologyCategories.includes(colorByVariable),
    [geologyCategories, colorByVariable]
  );

  const geologyCategoryIntervalsByHole = useMemo(() => {
    if (!isCategorical || !colorByVariable) return null;
    return buildCategoryIntervalsByHole(geologyHoles, colorByVariable);
  }, [isCategorical, geologyHoles, colorByVariable]);

  const assayIntervalsByHole = useMemo(
    () => buildAssayIntervalsByHole(assayState?.holes || []),
    [assayState]
  );

  const selectedAssayIntervalsByHole = useMemo(() => {
    if (colorByVariable === 'None' || isCategorical) return null;
    // For "Has Assay Data" mode, return all intervals (not filtered by variable)
    if (colorByVariable === '__HAS_ASSAY__') return assayIntervalsByHole;
    return mapIntervalsForVariable(assayIntervalsByHole, colorByVariable);
  }, [assayIntervalsByHole, colorByVariable, isCategorical]);

  const stripLogData = useMemo(() => {
    if (!showStripLogs || !holes?.length || !selectedAssayIntervalsByHole || isCategorical
      || colorByVariable === 'None' || colorByVariable === '__HAS_ASSAY__') return null;
    const allValues = Object.values(selectedAssayIntervalsByHole)
      .flatMap((ivs) => ivs.map((iv) => Number(iv.value)))
      .filter(Number.isFinite);
    const valueRange = finiteValueRange(allValues);
    const valueMin = valueRange?.min ?? null;
    const valueMax = valueRange?.max ?? null;
    const color = commodityColorForVariable(colorByVariable);
    const logs = holes.flatMap((hole) => {
      const key = normalizeHoleKey(hole.id);
      const intervals = selectedAssayIntervalsByHole[key];
      if (!intervals?.length) return [];
      const depths = intervals.map((iv) => (iv.from + iv.to) / 2);
      const values = intervals.map((iv) => Number(iv.value));
      if (values.filter(Number.isFinite).length < 2) return [];
      return [{ holeId: hole.id, depths, values, options: { color, valueMin, valueMax } }];
    });
    return logs.length ? logs : null;
  }, [showStripLogs, holes, selectedAssayIntervalsByHole, isCategorical, colorByVariable]);

  const colorOptions = useMemo(() => ({
    selectedAssayVariable: colorByVariable === 'None' ? '' : colorByVariable,
    assayIntervalsByHole: isCategorical ? geologyCategoryIntervalsByHole : selectedAssayIntervalsByHole,
    isCategoricalVariable: isCategorical,
    scaleMode,
    continuous,
  }), [colorByVariable, isCategorical, geologyCategoryIntervalsByHole, selectedAssayIntervalsByHole, scaleMode, continuous]);
  colorOptionsRef.current = colorOptions;

  const projectTo28350 = useMemo(() => {
    const def = '+proj=utm +zone=50 +south +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs';
    proj4.defs('EPSG:28350', def);
    return (lat, lon) => {
      try {
        const [x, y] = proj4('EPSG:4326', 'EPSG:28350', [lon, lat]);
        return { x, y };
      } catch (e) {
        console.warn('Projection failed', e);
        return { x: 0, y: 0 };
      }
    };
  }, []);

  useEffect(() => {
    if (holes && holes.length) {
      setPrecomputedAttempted(true);
      return;
    }
    loadDemoPrecomputedDesurveyFile()
      .then((precomputedFile) => parseDrillholesCSV(precomputedFile))
      .then((parsed) => {
        const normalized = (parsed?.holes || []).map((hole) => ({
          id: hole.id,
          project: hole.points?.[0]?.project_id || '',
          points: (hole.points || []).map((point) => ({
            x: Number(point.x),
            y: Number(point.y),
            z: Number(point.z),
            md: Number(point.md)
          }))
        }));
        if (!normalized.length) return;
        const limited = normalized.slice(0, MAX_SCENE_HOLES);
        setHoles(limited);
        setUsingPrecomputed(true);
      })
      .catch((err) => {
        console.info('Precomputed desurvey load skipped:', err.message);
      })
      .finally(() => setPrecomputedAttempted(true));
  }, [holes]);

  // Render structural discs once both holes and structureRows are available
  useEffect(() => {
    if (sceneRef.current && holes?.length && structureRows?.length) {
      // The GSWA sample logs the structure type as a 'defect' code (fr, jt,
      // vn, ...); the discs read 'structure_type' for their colour and click
      // payload, and their default colours are keyed by full names. Give the
      // most common codes on the drawn holes one palette colour each; rarer
      // codes stay the default grey rather than repeat a colour.
      const rows = structureRows.map((row) => (row.structure_type == null && row.defect != null
        ? { ...row, structure_type: row.defect }
        : row));
      const drawnHoles = new Set(holes.map((hole) => normalizeHoleKey(hole.id)));
      const counts = new Map();
      for (const row of rows) {
        if (!drawnHoles.has(normalizeHoleKey(row.hole_id))) continue;
        const type = row.structure_type == null ? '' : `${row.structure_type}`.toLowerCase().trim();
        if (type) counts.set(type, (counts.get(type) || 0) + 1);
      }
      const colorMap = Object.fromEntries([...counts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, MULTI_SERIES_COLORWAY.length)
        .map(([type], i) => [type, MULTI_SERIES_COLORWAY[i]]));
      sceneRef.current.setStructuralDiscs(rows, holes, { radius: 5, opacity: 0.75, colorMap });
    }
  }, [holes, structureRows]);

  // Toggle disc visibility
  useEffect(() => {
    sceneRef.current?.setStructuralDiscsVisible(showStructuralDiscs);
  }, [showStructuralDiscs]);

  // Background colour
  useEffect(() => {
    sceneRef.current?.setBackground(darkBackground ? 'black' : 'white');
  }, [darkBackground, sceneInstance]);

  // Strip logs
  useEffect(() => {
    if (!sceneRef.current || !holes?.length) return;
    if (stripLogData?.length) {
      sceneRef.current.setStripLogs(holes, stripLogData);
    } else {
      sceneRef.current.clearStripLogs?.();
    }
  }, [holes, stripLogData]);

  // Perspective slider
  useEffect(() => {
    sceneRef.current?.setCameraFov(FOV_STEPS[perspectiveLevel]);
  }, [perspectiveLevel]);

  // Auto-load canonical GSWA survey if no precomputed data
  useEffect(() => {
    if (!precomputedAttempted) return;
    if (usingPrecomputed) return;
    if (!collars.length) return;
    if (holes && holes.length >= MAX_SCENE_HOLES) return;

    loadDemoSurveyCsvText()
      .then((csvText) => parseSurveyCSV(csvText))
      .then((surveyRows) => {
        if (!surveyRows || !surveyRows.length) return;
        processAndSetHoles(surveyRows);
      })
      .catch((err) => {
        console.info('Auto-load of GSWA survey skipped:', err.message);
      });
  }, [holes, collars, precomputedAttempted, usingPrecomputed]);

  // Initialize shared 3D scene
  useEffect(() => {
    if (!containerRef.current) return;
    const scene = new Baselode3DScene();
    let viewSaveInterval = null;
    scene.init(containerRef.current);
    scene.setDrillholeClickHandler((meta) => setSelectedHole(meta));
    scene.setEmptyClickHandler(() => setSelectedHole(null));
    scene.setProjectionChangeHandler((mode) => setProjection(mode));
    scene.setSectionStepHandler((position) => {
      if (sectionRef.current?.active) setSectionPosition(position);
      if (sliceRef.current?.active) setSlicePosition(position);
    });
    scene.setEscapeHandler(() => {
      setSelectedHole(null);
      if (sectionRef.current?.active) { sectionRef.current.disable(); setSectionAxis(null); }
      if (sliceRef.current?.active) { sliceRef.current.disable(); setSliceAxis(null); }
      setControlMode('orbit');
    });
    sectionRef.current = new SectionHelper(scene);
    sliceRef.current = new SliceHelper(scene);
    scene.setControlMode(controlMode);
    // Only persist views once holes are on screen; otherwise React's dev-mode
    // double mount would cache the pristine start-up camera and suppress the
    // initial fit.
    if (typeof scene.setViewChangeHandler === 'function') {
      scene.setViewChangeHandler((viewState) => {
        if (renderedHolesRef.current) saveCachedCameraView(viewState);
      });
    } else {
      viewSaveInterval = window.setInterval(() => {
        const viewState = getSceneViewState(scene);
        if (viewState) saveCachedCameraView(viewState);
      }, 300);
    }
    const cachedView = loadCachedCameraView();
    if (cachedView) {
      restoredCameraRef.current = setSceneViewState(scene, cachedView);
    }
    sceneRef.current = scene;
    setSceneInstance(scene);
    if (typeof window !== 'undefined') window.__baselodeScene = scene; // dev aid for tooling and tests

    // Follow the container's size (window resizes, and reflows such as the
    // header settling once the web fonts load); the window listener is only
    // a fallback where ResizeObserver is missing.
    const handleResize = () => scene.resize();
    const resizeObserver = typeof ResizeObserver === 'undefined' || !scene.container
      ? null
      : new ResizeObserver(handleResize);
    if (resizeObserver) resizeObserver.observe(scene.container);
    else window.addEventListener('resize', handleResize);

    return () => {
      if (viewSaveInterval) window.clearInterval(viewSaveInterval);
      const viewState = getSceneViewState(scene);
      if (viewState && renderedHolesRef.current) saveCachedCameraView(viewState);
      window.removeEventListener('resize', handleResize);
      resizeObserver?.disconnect();
      sectionRef.current?.dispose();
      sliceRef.current?.dispose();
      scene.dispose();
      setSceneInstance(null);
    };
  }, []);

  // Scene presentation toggles
  useEffect(() => { sceneRef.current?.setGroundGridVisible(showGrid); }, [showGrid, holes]);
  useEffect(() => { sceneRef.current?.setExtentBoxVisible(showExtent); }, [showExtent, holes]);
  useEffect(() => { sceneRef.current?.setDrillholeAnnotations({ labels: showLabels, collars: showCollars }); }, [showLabels, showCollars, holes]);
  useEffect(() => { sceneRef.current?.setFogEnabled(fog); }, [fog, holes]);
  useEffect(() => { sceneRef.current?.setDrillholeLod({ enabled: lodEnabled }); }, [lodEnabled, holes]);
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    scene.setDrillholeRadius({ radius: baseRadiusRef.current * radiusScale, screenPixels: constantWidth ? 5 * radiusScale : 0 });
  }, [radiusScale, constantWidth, holes]);
  // Applied on filter change and again right after a geometry rebuild (see
  // the holes effect), because a new layer starts unfiltered.
  useEffect(() => {
    if (renderedHolesRef.current === holes) applyHoleFilter(sceneRef.current, holes, filterText);
  }, [filterText, holes]);
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (scene.getProjection() !== projection) scene.setProjection(projection);
  }, [projection]);

  useEffect(() => {
    if (sceneRef.current) {
      sceneRef.current.setControlMode(controlMode);
    }
  }, [controlMode]);

  const rangeFor = (axis) => {
    const bounds = sceneRef.current?.lastBounds;
    if (!bounds) return null;
    return axis === 'y' ? { min: bounds.minY, max: bounds.maxY } : { min: bounds.minX, max: bounds.maxX };
  };

  const toggleSection = (axis) => {
    if (sectionAxis === axis) { sectionRef.current?.disable(); setSectionAxis(null); return; }
    sliceRef.current?.disable();
    const range = rangeFor(axis); const position = range ? (range.min + range.max) / 2 : 0;
    sectionRef.current?.enable(axis, position); setSectionAxis(axis); setSectionPosition(position); setSliceAxis(null);
  };
  const updateSection = (position) => { sectionRef.current?.setPosition(position); setSectionPosition(position); };
  const toggleSlice = (axis) => {
    if (sliceAxis) { sliceRef.current?.disable(); setSliceAxis(null); return; }
    sectionRef.current?.disable();
    const range = rangeFor(axis); const position = range ? (range.min + range.max) / 2 : 0;
    sliceRef.current?.enable(axis, position, sliceWidth); setSliceAxis(axis); setSlicePosition(position); setSectionAxis(null);
  };
  const updateSliceAxis = (axis) => { const range = rangeFor(axis); const position = range ? (range.min + range.max) / 2 : 0; sliceRef.current?.enable(axis, position, sliceWidth); setSliceAxis(axis); setSlicePosition(position); };
  const updateSlice = (position) => { sliceRef.current?.setPosition(position); setSlicePosition(position); };
  const updateSliceWidth = (width) => { if (!Number.isFinite(width) || width <= 0) return; sliceRef.current?.setWidth(width); setSliceWidth(width); };

  // Geometry is built once per hole set; colour changes never rebuild it.
  useEffect(() => {
    const scene = sceneRef.current;
    if (scene && holes && holes.length) {
      const preserveView = renderedHolesRef.current === holes || restoredCameraRef.current;
      scene.setDrillholes(holes, {
        ...colorOptionsRef.current,
        preserveView,
        labels: showLabels,
        collars: showCollars,
        lod: { enabled: lodEnabled },
      });
      baseRadiusRef.current = scene.drillholeLayer?.radius || 1;
      scene.setDrillholeRadius({ radius: baseRadiusRef.current * radiusScale, screenPixels: constantWidth ? 5 * radiusScale : 0 });
      setLegend(scene.getDrillholeLegend());
      renderedHolesRef.current = holes;
      restoredCameraRef.current = false;
      applyHoleFilter(scene, holes, filterTextRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [holes]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || !holes?.length || renderedHolesRef.current !== holes) return;
    setLegend(scene.setDrillholeColorBy(colorOptions));
  }, [colorOptions, holes]);

  const processAndSetHoles = (surveyRows) => {
    if (!collars.length) {
      setError('No cached collars found. Load collars on Home first.');
      return;
    }
    const start = performance.now();
    const projectedCollars = collars.map((c) => ({
      id: c.holeId || c.hole_id || c.id,
      project: c.project || '',
      lat: c.lat,
      lng: c.lng,
      zone50: projectTo28350(c.lat, c.lng)
    }));
    const canonicalCollars = projectedCollars
      .filter((c) => c.id && Number.isFinite(c.zone50.x) && Number.isFinite(c.zone50.y))
      .map((c) => ({
        hole_id: c.id,
        easting: c.zone50.x,
        northing: c.zone50.y,
        elevation: 0
      }));
    const desurveyed = minimumCurvatureDesurvey(canonicalCollars, surveyRows, { step: null });
    const elapsedMs = performance.now() - start;
    setDesurveyMs(elapsedMs);
    console.info('Desurvey profiling', {
      elapsedMs,
      collarCount: collars.length,
      surveyRowCount: surveyRows.length,
      desurveyedPointCount: desurveyed.length
    });

    if (!desurveyed.length) {
      setError('No matching holes found between survey and cached collars.');
      return;
    }

    const centroid = projectedCollars.reduce(
      (acc, c) => {
        acc.x += c.zone50.x;
        acc.y += c.zone50.y;
        return acc;
      },
      { x: 0, y: 0 }
    );
    centroid.x /= projectedCollars.length;
    centroid.y /= projectedCollars.length;

    const collarById = new Map(projectedCollars.map((collar) => [normalizeHoleKey(collar.id), collar]));
    const linestringsByHole = new Map();
    desurveyed.forEach((point) => {
      const key = normalizeHoleKey(point.hole_id);
      const collar = collarById.get(key);
      if (!collar || !Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.z)) return;
      if (!linestringsByHole.has(key)) {
        linestringsByHole.set(key, { id: collar.id, project: collar.project, points: [] });
      }
      linestringsByHole.get(key).points.push({
        x: point.x - centroid.x,
        y: point.y - centroid.y,
        z: point.z,
        md: point.md
      });
    });

    const shiftedHoles = [...linestringsByHole.values()];

    const limitedHoles = shiftedHoles.slice(0, MAX_SCENE_HOLES);

    setHoles(limitedHoles);
  };

  return (
    <div className="drillhole-container">
      <div className="drillhole-header">
        <h1>Drillhole Viewer</h1>
        <div className="drillhole-controls">
          <label className="drillhole-color-control">
            Color by
            <select
              className="drillhole-select"
              value={colorByVariable}
              onChange={(e) => setColorByVariable(e.target.value)}
            >
              <option value="None">None</option>
              {assayVariables.map((variable) => (
                <option key={variable} value={variable}>
                  {variable === '__HAS_ASSAY__' ? 'Has Assay Data' : variable}
                </option>
              ))}
              {geologyCategories.length > 0 && (
                <optgroup label="Geology">
                  {geologyCategories.map((v) => (
                    <option key={v} value={v}>{v}</option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
          {structureRows?.length > 0 && (
            <label className="drillhole-color-control">
              <input
                type="checkbox"
                checked={showStructuralDiscs}
                onChange={(e) => setShowStructuralDiscs(e.target.checked)}
              />
              Structural discs
            </label>
          )}
          {!isCategorical && colorByVariable !== 'None' && colorByVariable !== '__HAS_ASSAY__' && (
            <label className="drillhole-color-control">
              <input
                type="checkbox"
                checked={showStripLogs}
                onChange={(e) => setShowStripLogs(e.target.checked)}
              />
              Strip logs
            </label>
          )}
          {!isCategorical && colorByVariable !== 'None' && colorByVariable !== '__HAS_ASSAY__' && (
            <label className="drillhole-color-control">
              Scale
              <select className="drillhole-select" value={scaleMode} onChange={(e) => setScaleMode(e.target.value)}>
                {SCALE_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
              {scaleMode !== 'quantile' && (
                <label className="drillhole-color-control">
                  <input type="checkbox" checked={continuous} onChange={(e) => setContinuous(e.target.checked)} />
                  Smooth
                </label>
              )}
            </label>
          )}
          <label className="drillhole-projection-slider" title={projection === 'orthographic' ? 'Field of view applies to the perspective camera' : 'Field of view'}>
            Narrow
            <input
              type="range"
              min={0}
              max={FOV_STEPS.length - 1}
              step={1}
              value={perspectiveLevel}
              disabled={projection === 'orthographic'}
              onChange={(e) => setPerspectiveLevel(Number(e.target.value))}
            />
            Wide
          </label>
          {holes && (
            <span className="drillhole-info">
              {holes.length} drillholes loaded
            </span>
          )}
          {desurveyMs !== null && (
            <span className="drillhole-info">Desurveyed in {desurveyMs.toFixed(1)} ms</span>
          )}
          {error && <span className="drillhole-info error">{error}</span>}
          {legend && legend.entries.length > 0 && (
            <div className="drillhole-legend" aria-label={`Color legend for ${legend.variable || colorByVariable}`}>
              <div className="drillhole-legend-title">
                Legend ({colorByVariable === '__HAS_ASSAY__' ? 'Has Assay Data' : colorByVariable})
              </div>
              <div className={`drillhole-legend-grid${legend.entries[0]?.continuous ? ' drillhole-legend-grid--ramp' : ''}`}>
                {legend.entries.map((entry, index) => (
                  <div key={`${entry.label}-${index}`} className="drillhole-legend-item">
                    <span className="drillhole-legend-swatch" style={{ background: entry.color }} />
                    <span className="drillhole-legend-label">{entry.label}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="canvas-container" ref={containerRef}>
        <div className="zoom-slider-overlay">
          <span className="zoom-label">+</span>
          <div className="zoom-slider-track">
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              defaultValue={50}
              className="zoom-slider"
              onChange={(e) => {
                const newVal = Number(e.target.value);
                const delta = newVal - zoomSliderPrevRef.current;
                // Reset to centre so the slider can always be dragged again
                e.target.value = 50;
                zoomSliderPrevRef.current = 50;
                sceneRef.current?.dolly(Math.pow(0.95, delta));
              }}
            />
          </div>
          <span className="zoom-label">−</span>
        </div>
        {!holes && (
          <div className="placeholder-message">
            <div className="icon">🔍</div>
            <p>Loading demo survey and cached collars...</p>
          </div>
        )}
        <Baselode3DHud scene={sceneInstance} dark={darkBackground} paths={overviewPaths} />
        <Baselode3DControls
          controlMode={controlMode}
          onToggleFly={() => setControlMode((m) => (m === 'orbit' ? 'fly' : 'orbit'))}
          onRecenter={() => sceneRef.current?.recenter()}
          onLookDown={() => sceneRef.current?.lookDown()}
          onFit={() => sceneRef.current?.fitAll()}
          darkBackground={darkBackground}
          onToggleDarkBackground={(e) => setDarkBackground(e.target.checked)}
          projection={projection}
          onToggleProjection={() => setProjection((p) => (p === 'orthographic' ? 'perspective' : 'orthographic'))}
          showGrid={showGrid} onToggleGrid={setShowGrid}
          showExtent={showExtent} onToggleExtent={setShowExtent}
          showLabels={showLabels} onToggleLabels={setShowLabels}
          showCollars={showCollars} onToggleCollars={setShowCollars}
          fog={fog} onToggleFog={setFog}
          radiusScale={radiusScale} onSetRadiusScale={setRadiusScale}
          constantWidth={constantWidth} onToggleConstantWidth={setConstantWidth}
          lodEnabled={lodEnabled} onToggleLod={setLodEnabled}
          filterText={filterText} onSetFilterText={setFilterText}
          sectionAxis={sectionAxis} sectionPosition={sectionPosition} sectionRange={rangeFor(sectionAxis)} onToggleSection={toggleSection} onSetSectionPosition={updateSection}
          sliceAxis={sliceAxis} slicePosition={slicePosition} sliceWidth={sliceWidth} sliceRange={rangeFor(sliceAxis)} onToggleSlice={toggleSlice} onSetSliceAxis={updateSliceAxis} onSetSlicePosition={updateSlice} onSetSliceWidth={updateSliceWidth}
          overviewBounds={sceneRef.current?.lastBounds || null}
          overviewPaths={overviewPaths}
        />
        {selectedHole && (
          <div className="selection-popup">
            {selectedHole.type === 'structure' ? (
              // The scene reports disc clicks through the drillhole click
              // handler, as the measurement's fields with type 'structure'.
              <>
                <div className="selection-header">Structure selected</div>
                <div className="selection-body">
                  {selectedHole.structure_type && <div><strong>Type:</strong> {selectedHole.structure_type}</div>}
                  <div><strong>Hole ID:</strong> {selectedHole.hole_id ?? 'N/A'}</div>
                  {selectedHole.depth != null && Number.isFinite(Number(selectedHole.depth)) && <div><strong>Depth:</strong> {Number(selectedHole.depth).toFixed(1)} m</div>}
                  {Number.isFinite(selectedHole.dip) && <div><strong>Dip:</strong> {selectedHole.dip.toFixed(0)}°</div>}
                  {Number.isFinite(selectedHole.azimuth) && <div><strong>Azimuth:</strong> {selectedHole.azimuth.toFixed(0)}°</div>}
                  {selectedHole.comments && <div><strong>Comments:</strong> {selectedHole.comments}</div>}
                </div>
              </>
            ) : (
              <>
                <div className="selection-header">Drillhole selected</div>
                <div className="selection-body">
                  <div><strong>Hole ID:</strong> {selectedHole.holeId}</div>
                  <div><strong>Project:</strong> {selectedHole.project || 'N/A'}</div>
                  {Number.isFinite(selectedHole.md) && <div><strong>Depth:</strong> {selectedHole.md.toFixed(1)} m</div>}
                  <div className="selection-hint">F frames it · . pivots on it</div>
                </div>
              </>
            )}
            <button className="ghost-button" type="button" onClick={() => setSelectedHole(null)}>
              Close
            </button>
          </div>
        )}
      </div>
      {(() => {
        const dataSourceTarget = typeof document !== 'undefined' ? document.getElementById('data-source-slot') : null;
        if (!dataSourceTarget) return null;
        const dataSourceInfo = (
          <div className="data-source-text">
            {(collars.length > 0 || holes?.length > 0) && (
              <div>
                demo_gswa
                {collars.length > 0 && ` (${collars.length} collars`}
                {holes?.length > 0 && `${collars.length > 0 ? ', ' : ' ('}${holes.length} surveys`}
                {(collars.length > 0 || holes?.length > 0) && ')'}
              </div>
            )}
          </div>
        );
        return createPortal(dataSourceInfo, dataSourceTarget);
      })()}
    </div>
  );
}

export default Drillhole;

function buildAssayIntervalsByHole(assayHoles) {
  const byHole = {};
  (assayHoles || []).forEach((hole) => {
    const holeId = hole?.id;
    if (!holeId) return;
    const seen = new Set();
    const intervals = [];
    (hole.points || []).forEach((point) => {
      const from = Number(point?.from ?? point?.samp_from ?? point?.fromdepth ?? point?.from_depth ?? point?.depth_from);
      const to = Number(point?.to ?? point?.samp_to ?? point?.todepth ?? point?.to_depth ?? point?.depth_to);
      if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return;
      const key = `${from}:${to}`;
      if (seen.has(key)) return;
      seen.add(key);
      intervals.push({ from, to, values: { ...point } });
    });
    if (intervals.length) {
      const sorted = intervals.sort((a, b) => a.from - b.from);
      const aliases = new Set([
        normalizeHoleKey(holeId),
        normalizeHoleKey(sorted[0]?.values?.hole_id),
        normalizeHoleKey(sorted[0]?.values?.holeid),
        normalizeHoleKey(sorted[0]?.values?.anumber),
        normalizeHoleKey(sorted[0]?.values?.id)
      ]);
      aliases.forEach((alias) => {
        if (!alias) return;
        byHole[alias] = sorted;
      });
    }
  });
  return byHole;
}

function mapIntervalsForVariable(intervalsByHole, variable) {
  if (!variable) return null;
  const mapped = {};
  Object.entries(intervalsByHole || {}).forEach(([holeId, intervals]) => {
    const normalizedHoleId = normalizeHoleKey(holeId);
    const entries = (intervals || []).map((interval) => ({
      from: interval.from,
      to: interval.to,
      value: Number(interval?.values?.[variable])
    })).filter((entry) => Number.isFinite(entry.value));
    if (entries.length) {
      mapped[normalizedHoleId] = entries;
    }
  });
  return mapped;
}

function normalizeHoleKey(value) {
  return `${value ?? ''}`.trim().toLowerCase();
}

function applyHoleFilter(scene, holes, filterText) {
  if (!scene || !holes?.length) return;
  const needle = `${filterText || ''}`.trim().toLowerCase();
  if (!needle) { scene.setDrillholeFilter(null); return; }
  scene.setDrillholeFilter(holes.filter((h) => `${h.id}`.toLowerCase().includes(needle)).map((h) => h.id));
}

function finiteValueRange(values) {
  let min = Infinity;
  let max = -Infinity;
  let count = 0;
  for (const value of values || []) {
    if (!Number.isFinite(value)) continue;
    if (value < min) min = value;
    if (value > max) max = value;
    count += 1;
  }
  return count ? { min, max } : null;
}

function buildCategoryIntervalsByHole(holes, variable) {
  const byHole = {};
  (holes || []).forEach((hole) => {
    const holeId = hole?.id || hole?.holeId;
    if (!holeId) return;
    const seen = new Set();
    const intervals = [];
    (hole.points || []).forEach((point) => {
      const from = Number(point?.from);
      const to = Number(point?.to);
      if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return;
      const key = `${from}:${to}`;
      if (seen.has(key)) return;
      seen.add(key);
      const value = point[variable];
      if (value == null || String(value).trim() === '') return;
      intervals.push({ from, to, value: String(value).trim() });
    });
    if (intervals.length) {
      byHole[normalizeHoleKey(holeId)] = intervals.sort((a, b) => a.from - b.from);
    }
  });
  return byHole;
}

/**
 * Return a commodity-aware line colour for the given assay variable name,
 * falling back to a neutral dark red if the element is not recognised.
 */
function commodityColorForVariable(variable) {
  if (!variable) return '#8b1e3f';
  const tokens = variable.split(/[_\-/\s]+/);
  for (const token of tokens) {
    if (Object.prototype.hasOwnProperty.call(COMMODITY_COLOURS, token)) return COMMODITY_COLOURS[token];
    const low = token.toLowerCase();
    for (const [key, colour] of Object.entries(COMMODITY_COLOURS)) {
      if (key.toLowerCase() === low) return colour;
    }
  }
  return '#8b1e3f';
}

function isFfCompanyHole(hole) {
  const candidate = `${hole?.id || ''}`.trim().toUpperCase();
  return candidate.startsWith('FF');
}

function loadCachedCameraView() {
  try {
    const raw = localStorage.getItem(CAMERA_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (e) {
    console.warn('Failed to load cached drillhole camera view', e);
    return null;
  }
}

function saveCachedCameraView(viewState) {
  try {
    localStorage.setItem(CAMERA_CACHE_KEY, JSON.stringify(viewState));
  } catch (e) {
    console.warn('Failed to cache drillhole camera view', e);
  }
}

function getSceneViewState(scene) {
  if (!scene) return null;
  if (typeof scene.getViewState === 'function') {
    return scene.getViewState();
  }
  const camera = scene.camera;
  const target = scene.controls?.target;
  if (!camera || !target) return null;
  return {
    camera: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
    target: { x: target.x, y: target.y, z: target.z },
    up: { x: camera.up.x, y: camera.up.y, z: camera.up.z }
  };
}

function setSceneViewState(scene, viewState) {
  if (!scene || !viewState) return false;
  if (typeof scene.setViewState === 'function') {
    return scene.setViewState(viewState);
  }
  const camera = scene.camera;
  const controls = scene.controls;
  if (!camera || !controls) return false;
  const cam = viewState.camera || {};
  const tgt = viewState.target || {};
  const up = viewState.up || {};
  const values = [cam.x, cam.y, cam.z, tgt.x, tgt.y, tgt.z, up.x, up.y, up.z];
  if (!values.every(Number.isFinite)) return false;
  camera.position.set(cam.x, cam.y, cam.z);
  controls.target.set(tgt.x, tgt.y, tgt.z);
  camera.up.set(up.x, up.y, up.z);
  camera.lookAt(tgt.x, tgt.y, tgt.z);
  controls.update();
  return true;
}
