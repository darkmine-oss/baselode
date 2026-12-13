/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  deriveAssayProps,
  loadAssayHole,
  loadAssayMetadata
} from '../data/assayDataLoader.js';
import {
  buildTraceConfigsForHoleIds,
  coerceChartTypeForProperty,
  reorderHoleIds
} from '../data/traceGridConfig.js';
import { isMultiPropertyChartType, GRADED_COLOR_BY } from '../data/columnMeta.js';
import { buildIntervalPoints, holeHasData } from './drillholeViz.js';

/**
 * Merge two arrays of hole objects by holeId.
 * For holes that appear in both arrays, their points are concatenated.
 * @private
 */
export function mergeHoleSets(primary, extra) {
  if (!extra?.length) return primary;
  const byId = new Map(primary.map((h) => [h.id || h.holeId, { ...h }]));
  for (const eh of extra) {
    const id = eh.id || eh.holeId;
    if (!id) continue;
    if (byId.has(id)) {
      const existing = byId.get(id);
      // Dedupe by row reference: the extra-holes effect re-runs whenever the
      // caller's array identity changes (e.g. another async source lands),
      // re-presenting rows already merged — concatenating those again would
      // double every marker on point-based tracks.
      const mergedPoints = [...(existing.points || [])];
      const seenPoints = new Set(mergedPoints);
      for (const point of eh.points || []) {
        if (!seenPoints.has(point)) mergedPoints.push(point);
      }
      byId.set(id, { ...existing, points: mergedPoints });
    } else {
      byId.set(id, eh);
    }
  }
  return Array.from(byId.values());
}

/**
 * Build comment-type interval points from a hole.
 * Unlike buildIntervalPoints, this keeps intervals with empty/null comment values
 * so that buildCommentsConfig can draw the interval border rectangles.
 * @private
 */
function buildCommentPoints(hole, property) {
  if (!hole || !property) return [];
  const seen = new Set();
  const out = [];
  for (const p of hole.points || []) {
    let from = Number(p.from ?? p.samp_from ?? p.depth_from ?? p.from_depth);
    let to = Number(p.to ?? p.samp_to ?? p.depth_to ?? p.to_depth);
    // Point-schema rows (e.g. structural comments) carry only a depth; keep
    // them as zero-length intervals so the `annotations` chart type can pin
    // them. The `comment` boxes builder skips zero-length intervals itself.
    if (!Number.isFinite(from) || !Number.isFinite(to)) {
      const depth = Number(p.depth ?? p.md);
      if (Number.isFinite(depth)) {
        from = depth;
        to = depth;
      }
    }
    if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) continue;
    const key = `${from}-${to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ from, to, [property]: p[property] ?? '' });
  }
  return out;
}

/**
 * React hook for managing a grid of drillhole trace plots.
 * Handles loading assay data, optional extra hole data (e.g. structural intervals),
 * column metadata classification, and trace config coordination.
 *
 * @param {Object} options
 * @param {string} options.initialFocusedHoleId - Initial focused hole ID
 * @param {File|Blob|null} options.sourceFile - Assay data CSV file
 * @param {Array<Object>} options.extraHoles - Pre-parsed extra hole data (e.g. structural)
 * @param {number} options.plotCount - Number of plots in grid (default: 4)
 * @returns {Object} Hook state and actions
 */
export default function useDrillholeTraceGrid({
  initialFocusedHoleId = '',
  sourceFile = null,
  extraHoles = [],
  plotCount = 4
} = {}) {
  const [holes, setHoles] = useState([]);
  const [holeIds, setHoleIds] = useState([]);
  const [numericProps, setNumericProps] = useState([]);
  const [categoricalProps, setCategoricalProps] = useState([]);
  const [commentProps, setCommentProps] = useState([]);
  const [columnMeta, setColumnMeta] = useState({});
  const [defaultProp, setDefaultProp] = useState('');
  const [traceConfigs, setTraceConfigs] = useState([]);
  const [error, setError] = useState('');
  const [focusedHoleId, setFocusedHoleId] = useState(initialFocusedHoleId || '');
  const [loadingHoles, setLoadingHoles] = useState([]);
  const loadedSourceFileRef = useRef(null);

  const applyAssayState = (state) => {
    if (!state) return;
    setError('');
    setHoles(state.holes || []);
    setHoleIds((state.holes || []).map((h) => ({
      holeId: h.id || h.holeId
    })).filter((h) => h.holeId));
    setNumericProps(state.numericProps || []);
    setCategoricalProps(state.categoricalProps || []);
    setCommentProps(state.commentProps || []);
    setColumnMeta(state.columnMeta || {});
    setDefaultProp(state.defaultProp || '');
    setTraceConfigs(state.traceConfigs || []);
  };

  // Load metadata (hole IDs) from assay CSV on first mount
  useEffect(() => {
    if (!sourceFile || loadedSourceFileRef.current === sourceFile) return;
    loadedSourceFileRef.current = sourceFile;
    loadAssayMetadata(sourceFile)
      .then((ids) => {
        if (!ids) return;
        const uniqueIds = Array.from(new Map(ids.map((h) => [h.holeId, h])).values());
        setHoleIds(uniqueIds);
        setTraceConfigs(buildTraceConfigsForHoleIds({
          holeIds: uniqueIds.map((h) => h.holeId),
          focusedHoleId,
          plotCount,
          defaultProp: '',
          categoricalProps,
          commentProps,
          numericDefaultChartType: 'markers+line'
        }));
      })
      .catch((err) => {
        console.info('Assay metadata load skipped:', err.message);
      });
  }, [sourceFile, focusedHoleId, plotCount, categoricalProps, commentProps]);

  // Inject extra holes (structural etc.) into holeIds — always, regardless of whether
  // an assay sourceFile is also present. This ensures structural-only holes appear in
  // the dropdown even when assay data is loaded from a separate file.
  useEffect(() => {
    if (!extraHoles?.length) return;
    const ids = extraHoles
      .map((h) => ({ holeId: h.id || h.holeId }))
      .filter((h) => h.holeId);
    setHoleIds((prev) => {
      const existing = new Set(prev.map((h) => h.holeId));
      const newIds = ids.filter((h) => !existing.has(h.holeId));
      return newIds.length ? [...prev, ...newIds] : prev;
    });
  }, [extraHoles]);

  useEffect(() => {
    setError((prev) => (prev && prev.startsWith('Loading ') && prev.includes(' for hole ') ? prev : ''));
  }, [traceConfigs]);

  useEffect(() => {
    if (!holeIds.length) {
      setTraceConfigs([]);
      return;
    }
    const orderedHoleIds = reorderHoleIds(holeIds.map((h) => h.holeId), focusedHoleId);
    setTraceConfigs((prev) => {
      const next = Array.from({ length: plotCount }).map((_, idx) => {
        const existing = prev[idx] || {};
        const holeId = holeIds.some((h) => h.holeId === existing.holeId) ? existing.holeId : orderedHoleIds[idx] || holeIds[idx]?.holeId || '';
        const property = existing.property || defaultProp;
        const chartType = coerceChartTypeForProperty({
          property,
          chartType: existing.chartType,
          categoricalProps,
          commentProps,
          numericDefaultChartType: 'markers+line'
        });
        // Preserve every other config field (colorBy, multiProps, and the
        // display toggles logScale / stepped / fillArea / usePatterns /
        // startFromZero) — rebuilding from scratch snapped the TracePlot
        // checkboxes back on the next hook re-render.
        const { holeId: _prevHole, property: _prevProperty, chartType: _prevChart, ...preserved } = existing;
        return { ...preserved, holeId, property, chartType };
      });
      return next;
    });
  }, [holeIds, focusedHoleId, defaultProp, categoricalProps, commentProps, plotCount]);

  // Load assay hole data on demand as trace configs change
  useEffect(() => {
    if (!sourceFile) return;
    const needed = traceConfigs.map((cfg) => cfg.holeId).filter(Boolean);
    needed.forEach((holeId) => {
      const already = holes.some((h) => (h.id || h.holeId) === holeId);
      const loading = loadingHoles.includes(holeId);
      if (already || loading) return;
      setLoadingHoles((prev) => [...prev, holeId]);
      loadAssayHole(sourceFile, holeId)
        .then((hole) => {
          setLoadingHoles((prev) => prev.filter((id) => id !== holeId));
          if (!hole) return;
          setHoles((prev) => {
            const merged = mergeHoleSets(
              [...prev.filter((h) => (h.id || h.holeId) !== holeId), hole],
              extraHoles
            );
            const props = deriveAssayProps(merged);
            setNumericProps(props.numericProps);
            setCategoricalProps(props.categoricalProps);
            setCommentProps(props.commentProps);
            setColumnMeta(props.columnMeta);
            if (!defaultProp && props.defaultProp) {
              setDefaultProp(props.defaultProp);
              setTraceConfigs((configs) => configs.map((cfg) => ({
                ...cfg,
                property: cfg.property || props.defaultProp,
                chartType: coerceChartTypeForProperty({
                  property: cfg.property || props.defaultProp,
                  chartType: cfg.chartType,
                  categoricalProps: props.categoricalProps,
                  commentProps: props.commentProps,
                  numericDefaultChartType: 'markers+line'
                })
              })));
            }
            return merged;
          });
        })
        .catch((err) => {
          console.error(err);
          setLoadingHoles((prev) => prev.filter((id) => id !== holeId));
          setError(err.message || `Error loading hole ${holeId}`);
        });
    });
  }, [traceConfigs, sourceFile, holes, loadingHoles, defaultProp, extraHoles]);

  // Merge extra holes whenever they change (and assay holes are present)
  useEffect(() => {
    if (!extraHoles?.length) return;
    setHoles((prev) => {
      if (!prev.length) {
        // No assay data yet — seed from extra holes only
        const props = deriveAssayProps(extraHoles);
        setNumericProps(props.numericProps);
        setCategoricalProps(props.categoricalProps);
        setCommentProps(props.commentProps);
        setColumnMeta(props.columnMeta);
        if (!defaultProp && props.defaultProp) setDefaultProp(props.defaultProp);
        return extraHoles;
      }
      const merged = mergeHoleSets(prev, extraHoles);
      const props = deriveAssayProps(merged);
      setNumericProps(props.numericProps);
      setCategoricalProps(props.categoricalProps);
      setCommentProps(props.commentProps);
      setColumnMeta(props.columnMeta);
      if (!defaultProp && props.defaultProp) setDefaultProp(props.defaultProp);
      return merged;
    });
  }, [extraHoles]); // eslint-disable-line react-hooks/exhaustive-deps

  const propertyOptions = useMemo(
    () => [...numericProps, ...categoricalProps, ...commentProps],
    [numericProps, categoricalProps, commentProps]
  );

  const labeledHoleOptions = useMemo(
    () => holeIds
      .map((h) => ({ holeId: h.holeId, label: h.holeId }))
      .sort((a, b) => a.label.localeCompare(b.label)),
    [holeIds]
  );

  // Per-track cache: a track whose inputs are unchanged keeps its graph
  // object (and its points arrays), so its TracePlot does not redraw when
  // only another track's settings change. Holes are copied whenever the hole
  // set changes (mergeHoleSets), so edited data is always rebuilt.
  const graphCacheRef = useRef([]);
  const traceGraphs = useMemo(() => {
    const allProps = [...numericProps, ...categoricalProps, ...commentProps];
    const propsKey = [numericProps, categoricalProps, commentProps].map((list) => list.join('\u0000')).join('\u0001');
    const cache = graphCacheRef.current;
    const graphs = Array.from({ length: plotCount }).map((_, idx) => {
      const cfg = traceConfigs[idx] || {};
      const hole = holes.find((h) => (h.id || h.holeId) === cfg.holeId) || null;
      const inputs = [
        cfg.holeId, cfg.property, cfg.chartType, cfg.colorBy,
        Array.isArray(cfg.multiProps) ? cfg.multiProps.join('\u0000') : null,
        // The points array and its length catch rows appended in place.
        hole, hole?.points, hole?.points?.length, defaultProp, propsKey, loadingHoles.includes(cfg.holeId),
      ];
      const cached = cache[idx];
      if (cached && cached.inputs.every((value, i) => Object.is(value, inputs[i]))) return cached.graph;
      const graph = buildTraceGraph(cfg, hole);
      cache[idx] = { inputs, graph };
      return graph;
    });
    cache.length = plotCount;
    return graphs;

    function buildTraceGraph(cfg, hole) {

      // Per-hole property list: only columns this hole actually has data for
      const holePropertyOptions = hole
        ? allProps.filter((p) => holeHasData(hole, p))
        : allProps;

      let property = cfg.property || defaultProp;
      // Auto-select first available property if the configured one has no data for this hole
      if (hole && !holePropertyOptions.includes(property)) {
        property = holePropertyOptions[0] || property;
      }

      const isComment = commentProps.includes(property);
      const isCategorical = !isComment && categoricalProps.includes(property);
      const isTadpole = !isComment && !isCategorical && property === 'dip';
      const displayType = isComment ? 'comment' : isTadpole ? 'tadpole' : (isCategorical ? 'categorical' : 'numeric');

      const chartType = isTadpole
        ? (cfg.chartType === 'dip-azimuth' ? 'dip-azimuth' : 'tadpole')
        : cfg.chartType || (isComment ? 'comment' : (isCategorical ? 'categorical' : 'markers+line'));
      const holeId = cfg.holeId || hole?.id || hole?.holeId || '';

      // A copy, so a rebuilt structural graph always redraws (rows can be
      // appended to the hole's array in place).
      const points = isTadpole
        ? [...(hole?.points || [])]
        : isComment
          ? buildCommentPoints(hole, property)
          : buildIntervalPoints(hole, property, isCategorical);

      // Numeric/categorical sub-lists for the colour-by and multi-assay pickers.
      const numericOptions = holePropertyOptions.filter((p) => numericProps.includes(p));
      const categoricalOptions = holePropertyOptions.filter((p) => categoricalProps.includes(p));

      const isMulti = isMultiPropertyChartType(chartType);

      // Colour-by: join the numeric track to a separate categorical column's
      // intervals. Only meaningful for single-property numeric charts.
      let colorBy = null;
      // The graded sentinel is a rendering choice, not a categorical column —
      // reflect it back untouched so the "By value (graded)" pick sticks.
      const colorByCol = cfg.colorBy
        && (cfg.colorBy === GRADED_COLOR_BY || categoricalOptions.includes(cfg.colorBy))
        ? cfg.colorBy : '';
      if (!isCategorical && !isComment && !isTadpole && !isMulti
        && colorByCol && colorByCol !== GRADED_COLOR_BY && hole) {
        colorBy = { property: colorByCol, segments: buildIntervalPoints(hole, colorByCol, true) };
      }

      // Multi-assay: build one series per selected numeric column. Defaults to
      // the primary property plus the next couple of numeric columns.
      let multiSeries = null;
      let multiProps = Array.isArray(cfg.multiProps)
        ? cfg.multiProps.filter((p) => numericOptions.includes(p))
        : [];
      if (isMulti) {
        if (!multiProps.length) {
          const seed = property && numericOptions.includes(property) ? [property] : [];
          multiProps = [...new Set([...seed, ...numericOptions])].slice(0, 3);
        }
        multiSeries = hole
          ? multiProps
            .map((p) => ({ property: p, points: buildIntervalPoints(hole, p, false) }))
            .filter((s) => s.points.length)
          : [];
      }

      return {
        config: { holeId, property, chartType, colorBy: colorByCol, multiProps },
        hole,
        loading: loadingHoles.includes(cfg.holeId),
        isCategorical,
        isComment,
        isTadpole,
        displayType,
        points,
        propertyOptions: holePropertyOptions,
        numericOptions,
        colorByOptions: categoricalOptions,
        colorBy,
        multiSeries,
        label: holeId
      };
    }
  }, [traceConfigs, holes, defaultProp, categoricalProps, commentProps, loadingHoles, plotCount, numericProps]);

  const handleConfigChange = (index, patch) => {
    setTraceConfigs((prev) => {
      const next = [...prev];
      const base = next[index] || {};
      const merged = { ...base, ...patch };
      if (patch.property) {
        merged.chartType = coerceChartTypeForProperty({
          property: patch.property,
          chartType: merged.chartType,
          categoricalProps,
          commentProps,
          numericDefaultChartType: 'markers+line'
        });
      }
      next[index] = merged;
      return next;
    });
  };

  return {
    error,
    focusedHoleId,
    setFocusedHoleId,
    setError,
    holeCount: holeIds.length,
    numericProps,
    categoricalProps,
    commentProps,
    columnMeta,
    propertyOptions,
    labeledHoleOptions,
    traceGraphs,
    handleConfigChange
  };
}
