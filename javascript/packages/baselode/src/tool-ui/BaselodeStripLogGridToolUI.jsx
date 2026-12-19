/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Several holes side by side, each drawn with the same tracks against one
// shared depth window: a correlation view. Track settings, category colours
// and the category key are shared, so a change to a track applies to every
// hole and a category has one colour everywhere.

import { useCallback, useMemo } from 'react';
import { formatPropertyLabel } from '../data/propertyLabels.js';
import { stripLogDepthExtent } from './sizeLimits.js';
import { mergeCategoryLegends } from './stripLogLegend.js';
import {
  LegendChips,
  StripLogTrack,
  normalizeDepthRange,
  useStripLogState,
} from './BaselodeStripLogToolUI.jsx';
import { getToolUiThemeName, useToolUiTemplate } from './theme.js';

const legendReportKey = (holeId, track) => `${holeId}\u0000${track.id || track.property}`;

export function BaselodeStripLogGridToolUI({
  id,
  title,
  holes = [],
  tracks,
  height = 420,
  template: templateProp,
  showModeBar = false,
  propertyOptions,
  propertyMeta,
  deriveMetaFromRows = false,
  allowPropertySelection = false,
  allowChartTypeSelection,
  showLegend,
  depthRange,
  defaultDepthRange,
  onPropertyChange,
  onTrackChange,
  onIntervalClick,
  onDepthRangeChange,
}) {
  const [rootRef, template] = useToolUiTemplate(templateProp);
  // Tracks choose from every hole's columns.
  const allRows = useMemo(
    () => ({ id: id || 'holes', points: holes.flatMap((hole) => hole?.points || []) }),
    [holes, id],
  );
  // Without a window from the result, every hole starts on the depths of
  // all the holes, from the collar, so a depth sits at the same height in
  // each.
  const sharedDepthRange = useMemo(() => {
    // A usable window from the result decides; an unusable one ([10, 10])
    // falls back to the shared extent.
    if (normalizeDepthRange(depthRange) || normalizeDepthRange(defaultDepthRange)) return defaultDepthRange;
    const extent = stripLogDepthExtent(allRows.points);
    return extent ? [Math.min(0, extent[0]), extent[1]] : undefined;
  }, [allRows, defaultDepthRange, depthRange]);
  const {
    classified,
    resolvedPropertyMeta,
    trackState,
    requestedAssays,
    resolvedDepthRange,
    sharedColours,
    legendColumns,
    drawnLegends,
    handleLegendChange,
    sharedHidden,
    toggleShared,
    handleDepthRangeChange,
    handleDepthRangeReset,
    handleTrackChange,
  } = useStripLogState({
    hole: allRows,
    tracks,
    propertyOptions,
    propertyMeta,
    deriveMetaFromRows,
    allowPropertySelection,
    allowChartTypeSelection,
    showLegend,
    depthRange,
    defaultDepthRange: sharedDepthRange,
    onPropertyChange,
    onTrackChange,
    onDepthRangeChange,
  });

  const sharedKey = mergeCategoryLegends(
    holes.flatMap((hole) => trackState.map((track) => drawnLegends.get(legendReportKey(hole.id, track)))),
    sharedColours,
  );

  // Interval clicks name the hole they were on.
  const intervalClickByHole = useMemo(() => new Map(holes.map((hole) => [
    hole.id,
    onIntervalClick ? (event) => onIntervalClick({ ...event, holeId: hole.id }) : undefined,
  ])), [holes, onIntervalClick]);
  const depthRangeChangeByHole = useMemo(() => new Map(holes.map((hole) => [
    hole.id,
    (event) => handleDepthRangeChange({ ...event, holeId: hole.id }),
  ])), [holes, handleDepthRangeChange]);
  const depthRangeResetByHole = useMemo(() => new Map(holes.map((hole) => [
    hole.id,
    (event) => handleDepthRangeReset({ ...event, holeId: hole.id }),
  ])), [holes, handleDepthRangeReset]);
  const holeLabel = useCallback((hole) => hole.label || hole.id, []);

  return (
    <article
      ref={rootRef}
      className="baselode-tool baselode-tool-strip-log baselode-tool-strip-log-grid"
      data-tool-ui-id={id}
      data-baselode-theme={getToolUiThemeName(template)}
    >
      <header className="baselode-tool__header baselode-tool-strip-log__header">
        <div>
          <div className="baselode-tool__eyebrow baselode-tool-strip-log__eyebrow">
            {holes.length === 1 ? '1 hole' : `${holes.length} holes`}
          </div>
          <h3 className="baselode-tool__title">{title || 'Strip logs'}</h3>
        </div>
      </header>
      {sharedKey.length > 0 && (
        <div className="baselode-tool-strip-log__key">
          {sharedKey.map((group) => (
            <LegendChips
              key={group.column}
              title={formatPropertyLabel(group.column, resolvedPropertyMeta?.[group.column])}
              items={group.items}
              hidden={sharedHidden.get(group.column)}
              onToggle={(item) => toggleShared(group.column, item)}
            />
          ))}
        </div>
      )}
      <div
        className="baselode-tool-strip-log-grid__holes"
        style={{ '--baselode-tool-strip-log-grid-tracks': trackState.length }}
      >
        {holes.map((hole) => (
          <section key={hole.id} className="baselode-tool-strip-log-grid__hole" aria-label={`Hole ${holeLabel(hole)}`}>
            <h4 className="baselode-tool-strip-log-grid__hole-title" title={holeLabel(hole)}>{holeLabel(hole)}</h4>
            <div className="baselode-tool-strip-log__tracks" style={{ '--baselode-tool-strip-log-height': `${height}px` }}>
              {trackState.map((track, index) => (
                <StripLogTrack
                  key={track.id || track.property}
                  hole={hole}
                  track={track}
                  requestedAtStart={requestedAssays.get(track.id || track.property)}
                  classified={classified}
                  propertyMeta={resolvedPropertyMeta}
                  height={height}
                  template={template}
                  showModeBar={showModeBar}
                  depthRange={resolvedDepthRange}
                  categoryColours={legendColumns[index] ? sharedColours.get(legendColumns[index]) : undefined}
                  legendColumn={legendColumns[index]}
                  sharedHidden={legendColumns[index] ? sharedHidden.get(legendColumns[index]) : undefined}
                  legendKey={legendReportKey(hole.id, track)}
                  columnsHole={allRows}
                  onLegendChange={handleLegendChange}
                  onTrackChange={handleTrackChange}
                  onIntervalClick={intervalClickByHole.get(hole.id)}
                  onDepthRangeChange={depthRangeChangeByHole.get(hole.id)}
                  onDepthRangeReset={depthRangeResetByHole.get(hole.id)}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
    </article>
  );
}
