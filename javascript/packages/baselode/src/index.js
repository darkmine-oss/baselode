/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// --- Data model ---
export {
  DEFAULT_EXTENT_CRS,
  Extent,
} from './extent/Extent.js';

export {
  // Drilling and sampling primitives
  DATASOURCE,
  HOLE_ID,
  COLLAR_ID,
  DATASOURCE_HOLE_ID,
  HOLE_TYPE,
  MAX_DEPTH,
  SURFACE_SAMPLE_ID,
  SURFACE_SAMPLE_TYPE,
  DATASOURCE_SURFACE_SAMPLE_ID,
  PROJECT_ID,
  REPORT_NUMBER,
  // Collar / surface-sample locations
  LATITUDE,
  LONGITUDE,
  ELEVATION,
  EASTING,
  NORTHING,
  CRS,
  DATE_START,
  DATE_END,
  // Drilling survey primitives
  AZIMUTH,
  DIP,
  SURVEY_TYPE,
  // Sampling primitives
  SAMPLE_ID,
  DATASOURCE_SAMPLE_ID,
  FROM,
  TO,
  MID,
  DEPTH,
  // Structural geology primitives
  STRIKE,
  ALPHA,
  BETA,
  GEOLOGY_CODE,
  GEOLOGY_DESCRIPTION,
  // Block model geometry
  BLOCK_X,
  BLOCK_Y,
  BLOCK_Z,
  BLOCK_DX,
  BLOCK_DY,
  BLOCK_DZ,
  BLOCK_I,
  BLOCK_J,
  BLOCK_K,
  BLOCK_NI,
  BLOCK_NJ,
  BLOCK_NK,
  // Generics
  COMMENTS,
  EXTRA,
  // Constants and defaults
  GEOPHYSICS_NULL,
  GEOPHYSICS_NULL_SENTINEL,
  // Schemas
  BASELODE_DATA_MODEL_DRILL_COLLAR,
  BASELODE_DATA_MODEL_DRILL_SURVEY,
  BASELODE_DATA_MODEL_DRILL_ASSAY,
  BASELODE_DATA_MODEL_DRILL_GEOLOGY,
  BASELODE_DATA_MODEL_STRUCTURAL_POINT,
  BASELODE_DATA_MODEL_GEOPHYSICS,
  BASELODE_DATA_MODEL_SURFACE_SAMPLE,
  BASELODE_DATA_MODEL_BLOCK,
  // Column-name normalisation
  DEFAULT_COLUMN_MAP
} from './data/datamodel.js';

// --- Data layer ---
export {
  normalizeFieldName,
  standardizeColumns,
  standardizeRowArray
} from './data/keying.js';

export {
  parseAssayHoleIds,
  parseAssayHoleIdsFromRows,
  parseAssayHoleIdsWithAssays,
  parseAssayHoleIdsWithAssaysFromRows,
  parseAssayHole,
  parseAssayHoleFromRows,
  parseAssaysCSV,
  parseAssaysFromRows
} from './data/assayLoader.js';

export {
  normalizeCsvRow,
  pickFirstPresent
} from './data/csvRowUtils.js';

export {
  toError,
  withDataErrorContext,
  logDataWarning,
  logDataInfo
} from './data/dataErrorUtils.js';

export {
  ASSAY_NON_VALUE_FIELDS
} from './data/assayFieldSets.js';

export {
  reorderHoleIds,
  deriveAssayProps,
  loadAssayMetadata,
  loadAssayHole,
  buildAssayState,
  loadAssayFile,
  loadAssayFromRows
} from './data/assayDataLoader.js';

export {
  parseSurveyCSV,
  parseSurveyFromRows
} from './data/desurvey.js';

export {
  minimumCurvatureDesurvey,
  tangentialDesurvey,
  balancedTangentialDesurvey,
  midpointTangentialDesurvey,
  attachAssayPositions,
  buildTraces,
  interpolateTrajectory
} from './data/desurveyMethods.js';

export {
  parseDrillholesCSV,
  parseDrillholesFromRows
} from './data/drillholeLoader.js';

export {
  loadTable,
  loadCollars,
  loadSurveys,
  loadAssays,
  loadGeology,
  joinAssaysToTraces,
  filterByProject,
  coerceNumeric,
  assembleDataset
} from './data/datasetLoader.js';

export {
  parseBlockModelCSV,
  parseBlockModelFromRows,
  normalizeBlockRow,
  loadBlockModelMetadata,
  calculatePropertyStats,
  getBlockStats,
  filterBlocks,
  calculateBlockVolume,
  getColorForValue
} from './data/blockModelLoader.js';

export {
  parseStructuralPointsCSV,
  parseStructuralPointsFromRows,
  parseStructuralIntervalsCSV,
  parseStructuralIntervalsFromRows,
  parseStructuralCSV,
  parseStructuralFromRows,
  validateStructuralPoints,
  groupRowsByHole
} from './data/structuralLoader.js';

export {
  parseAssayCsvTextToHoles,
  parseAssayHolesFromRows,
  parseGeologyCsvText,
  parseGeologyFromRows,
  parseUnifiedDataset,
  parseUnifiedDatasetFromRows
} from './data/unifiedLoader.js';

export {
  significantIntercepts
} from './data/intercepts.js';

export {
  compositeIntervals
} from './data/composite.js';

export {
  BASELODE_DATA_MODEL_SCHEMAS,
  getBaselodeSchema
} from './data/schemas.js';

// Interactive plot wrappers — bundles each viz primitive with its
// own property pickers + view toggles so embedding apps don't have
// to reinvent the dropdown plumbing.
export { BaselodeScatterPanel } from './panels/BaselodeScatterPanel.jsx';
export { BaselodeHistogramPanel } from './panels/BaselodeHistogramPanel.jsx';
export { BaselodeBoxPanel } from './panels/BaselodeBoxPanel.jsx';
export { BaselodeViolinPanel } from './panels/BaselodeViolinPanel.jsx';
export { BaselodeTernaryPanel } from './panels/BaselodeTernaryPanel.jsx';
export { BaselodeStripLogPanel } from './panels/BaselodeStripLogPanel.jsx';
export { BaselodeStripLogGrid } from './panels/BaselodeStripLogGrid.jsx';
export {
  PlotPanel,
  PropertySelect,
  LogToggle,
  BarmodeSelect,
} from './panels/PanelControls.jsx';
export {
  detectNumericColumns,
  detectCategoricalColumns,
  defaultColorByColumn,
} from './panels/columnDetection.js';
export { useControllable } from './panels/useControllable.js';

export {
  intervalLength,
  fromToMidpoints,
  detectGaps,
  detectOverlaps,
  splitAt,
  clip,
  mergeTables
} from './data/intervals.js';

export {
  validateDrillholeDb,
  fixSingleStationSurveys,
  dropUnusableSurveyRows,
  synthesiseCollarStation,
  normalizeAzimuth,
  dropOrphanIntervals,
  swapInvertedIntervals,
  replaceBelowDetectionLimit,
  SEVERITY_ERROR,
  SEVERITY_WARNING,
  SEVERITY_INFO
} from './data/validateDrillholeDb.js';

export { DrillholeSet } from './data/drillholeSet.js';

export {
  parseGeophysicsCSV,
  parseGeophysicsFromRows,
  geophysicsToStripLogs,
} from './data/geophysicsLoader.js';

export {
  parseLasFile,
} from './data/lasLoader.js';

export {
  createGeophysicsRaster,
  getGeophysicsRasterBand,
  geophysicsRasterRange,
  loadGeoTiff,
  decimateGeophysicsRaster,
  geophysicsRasterFromBands,
} from './data/geophysicsRaster.js';
export {
  GEOPHYSICS_FILTER_METHODS,
  GEOPHYSICS_OPERATIONS,
  MIN_RTP_INCLINATION,
  geophysicsLowPass,
  geophysicsHighPass,
  geophysicsBandPass,
  geophysicsVerticalDerivative,
  geophysicsHorizontalDerivative,
  geophysicsTotalHorizontalDerivative,
  geophysicsTiltDerivative,
  geophysicsAnalyticSignal,
  geophysicsUpwardContinuation,
  geophysicsReduceToPole,
  processGeophysicsRaster,
} from './data/geophysicsProcessing.js';
export { parseErsHeader, ersCrs, readErs, loadErs } from './data/ersLoader.js';
export {
  GEOPHYSICS_SAMPLING_METHODS,
  sampleGeophysicsRaster,
  sampleGeophysicsRows,
  sampleGeophysicsProfile,
  geophysicsProfileStations,
} from './data/geophysicsSampling.js';
// Reprojects points with the same CRS definitions sampling uses.
export { transformPoints as transformCrsPoints } from './extent/crs.js';
export {
  GEOPHYSICS_COMBINE_OPERATIONS,
  cropGeophysicsRaster,
  clipGeophysicsRaster,
  combineGeophysicsRasters,
  fillGeophysicsGaps,
} from './data/geophysicsEditing.js';
export { DEFAULT_ERS_NULL, ersCoordinateSpace, encodeErs, encodeGeoTiff } from './data/geophysicsWriters.js';

export {
  interpolateTrace,
  alphaBetaToNormal,
  computeStructuralPositions
} from './data/structuralPositions.js';

export {
  alphaBetaToDipAzimuth
} from './data/structural.js';

// --- Column metadata ---
export {
  DISPLAY_NUMERIC,
  DISPLAY_CATEGORICAL,
  DISPLAY_COMMENT,
  DISPLAY_HIDDEN,
  DISPLAY_TADPOLE,
  CHART_OPTIONS,
  MULTI_PROPERTY_CHART_TYPES,
  LOG_SCALE_CHART_TYPES,
  GRADED_COLOR_BY,
  isMultiPropertyChartType,
  HIDDEN_COLUMNS,
  COMMENT_COLUMN_NAMES,
  classifyColumns,
  getChartOptions,
  defaultChartType
} from './data/columnMeta.js';

// --- Visualization layer ---
export {
  BASELODE_TEMPLATE_NAME,
  BASELODE_TEMPLATE,
  BASELODE_COLORWAY,
  BASELODE_LIGHT,
  BASELODE_LIGHT_TEMPLATE_NAME,
  BASELODE_LIGHT_TEMPLATE,
} from './viz/baselodeTemplate.js';

export {
  BASELODE_DARK,
  BASELODE_DARK_TEMPLATE_NAME,
  BASELODE_DARK_TEMPLATE,
} from './viz/baselodeDarkTemplate.js';

export {
  NUMERIC_LINE_COLOR,
  NUMERIC_MARKER_COLOR,
  ERROR_COLOR,
  MULTI_SERIES_COLORWAY,
  holeHasData,
  buildIntervalPoints,
  buildPlotConfig,
  buildCategoricalStripLogConfig,
  buildMultiAssayConfig,
  buildTwoCurveFillConfig,
  buildCompositionConfig,
  buildPlotlyColorscale,
  assignCategoriesByDepth,
  commodityColourForProperty
} from './viz/drillholeViz.js';

export {
  DEFAULT_UNIT_COLUMN,
  DEFAULT_ATTRIBUTE_COLUMN,
  formatPropertyLabel,
  resolvePropertyLabelParts,
  derivePropertyMeta
} from './data/propertyLabels.js';

export { default as TracePlot } from './viz/TracePlot.jsx';
export { default as useDrillholeTraceGrid } from './viz/useDrillholeTraceGrid.jsx';

export {
  ASSAY_COLOR_PALETTE_10,
  buildEqualRangeColorScale,
  getEqualRangeBinIndex,
  getEqualRangeColor
} from './viz/assayColorScale.js';

export {
  FALLBACK_COLOUR,
  COMMODITY_COLOURS,
  LITHOLOGY_COLOURS,
  LITHOLOGY_PATTERNS,
  BUILTIN_COLOUR_MAPS,
  BUILTIN_PATTERN_MAPS,
  getColour,
  resolveColourMap,
  resolvePatternMap
} from './viz/colourMap.js';

export {
  asNumeric,
  collectNumericValues,
  groupRowsBy,
  buildCategoricalColourResolver,
  NULLISH_CATEGORY,
} from './viz/analyticsViz.js';

export { buildScatterPlotConfig } from './viz/scatterViz.js';
export { PlanView, createPlanView, fitPlanView, planToScreen, screenToPlan, zoomPlanView, panPlanView } from './viz/planView.js';
export { buildHistogramPlotConfig } from './viz/histogramViz.js';
export { buildBoxPlotConfig } from './viz/boxPlotViz.js';
export { buildViolinPlotConfig } from './viz/violinPlotViz.js';
export { buildTernaryPlotConfig } from './viz/ternaryPlotViz.js';

export {
  projectTraceToSection,
  sectionWindow,
  planView,
  sectionView
} from './viz/view2d.js';

export {
  tracesAsSegments,
  intervalsAsTubes,
  annotationsFromIntervals
} from './viz/view3dPayload.js';

export {
  buildTadpoleConfig,
  buildStructuralStripConfig,
  buildCommentsConfig,
  buildPointLogConfig,
  buildDepthAnnotationsConfig,
  buildDipAzimuthConfig,
  buildStrikeDipSymbol
} from './viz/structuralViz.js';

export {
  dipAzimuthToNormal,
  buildStructuralDiscs,
  sortStructuralDiscs,
  structuralDiscAt
} from './viz/structuralScene.js';

export {
  createRasterOverlay,
  normalizeBounds,
  addRasterOverlay,
  removeRasterOverlay,
  setRasterOverlayOpacity,
  setRasterOverlayVisibility,
  setRasterOverlayElevation,
  getRasterOverlay,
  listRasterOverlays,
  clearRasterOverlays,
} from './viz/rasterOverlayScene.js';

export {
  createTerrainSurface,
  setTerrain,
  clearTerrain,
  setTerrainOpacity,
  setTerrainVisibility,
  getTerrain,
} from './viz/terrainScene.js';

export {
  GEOPHYSICS_COLOR_SCALES,
  GEOPHYSICS_PALETTES,
  GEOPHYSICS_STRETCH_MODES,
  DEFAULT_GEOPHYSICS_STRETCH,
  normalizeGeophysicsStretch,
  createGeophysicsStretch,
  geophysicsScaleColor,
  geophysicsColorGradient,
} from './viz/geophysicsColorScales.js';

export {
  DEFAULT_GEOPHYSICS_HILLSHADE,
  normalizeGeophysicsClipRange,
  geophysicsHillshade,
  geophysicsHillshadeZFactor,
  renderGeophysicsRaster,
} from './viz/geophysicsRasterViz.js';

export { GeophysicsRasterViewer, resolveGeophysicsView } from './viz/GeophysicsRasterViewer.jsx';

export {
  buildViewSignature,
  getViewState,
  setViewState,
  emitViewChangeIfNeeded,
  fitCameraToBounds,
  recenterCameraToOrigin,
  recenterOnBounds,
  lookDown,
  pan,
  dolly,
  focusOnLastBounds,
  focusOnPoint,
  setOrbitDepth,
  viewFromDirection,
  setControlMode,
  setProjection,
  replaceActiveCamera,
  updateClipPlanes,
  animateCameraTo,
  updateCameraTween,
  cancelCameraTween,
  isCameraAnimating,
  boundsSphere,
  fitDistanceForRadius,
  getCameraHeading,
  unitsPerPixel,
  setFov,
  FOV_MIN_DEG,
  FOV_MAX_DEG
} from './viz/baselode3dCameraControls.js';

export {
  getCategoryHexColor,
  setDrillholeColorBy,
  setDrillholeRadius,
  setDrillholeFilter,
  setSelectedDrillhole,
  getSelectedDrillhole,
  getDrillholeLegend,
  getDrillholeMeta,
  setDrillholeAnnotations,
  setDrillholeLod,
  pickDrillhole,
} from './viz/drillholeScene.js';

export {
  buildDrillholeTubeGeometry,
  updateTubeRadius,
  defaultTubeRadius,
} from './viz/drillholeTubeGeometry.js';

export {
  buildDrillholeColorLayer,
  resolveColorMode,
  holeBaseColor,
  sampleLayerColorBytes,
  intervalRunsForHole,
  NO_DATA_COLOR,
  PRESENCE_COLOR,
} from './viz/drillholeColorTexture.js';

export {
  createDrillholeUniforms,
  createDrillholeTubeMaterial,
} from './viz/drillholeMaterial.js';

export {
  niceNumber,
  formatMetres,
  describeGrid,
  createGroundGrid,
  createExtentBox,
} from './viz/sceneAnchors.js';

export { WalkControls, forwardFromAzimuthPitch, azimuthPitchFromForward } from './viz/walkControls.js';
export { pickScene } from './viz/sceneClickHandler.js';

export {
  STRIP_LOG_DEFAULT_PANEL_WIDTH,
  STRIP_LOG_DEFAULT_LATERAL_OFFSET,
  STRIP_LOG_DEFAULT_COLOR,
  normalizeStripLogOptions,
  getHoleVerticalExtent,
  buildStripLogLinePoints,
  buildStripLogGroup,
  setStripLogs,
  clearStripLogs,
} from './viz/stripLogScene.js';

export { default as Baselode3DScene } from './viz/baselode3dScene.js';
export { default as Baselode3DControls } from './viz/Baselode3DControls.jsx';
export { default as Baselode3DHud } from './viz/Baselode3DHud.jsx';
export { default as BlockModelWidget } from './viz/BlockModelWidget.jsx';

// --- Block model primitive (grid definition + operations) ---
export {
  createBlockModelDefinition,
  blockModelDefinitionFromDict,
  blockModelDefinitionToDict,
  blockModelRotationMatrix,
  localToWorld,
  worldToLocal,
  indexToWorld,
  worldToIndex,
  containsIndex,
  parentIndex,
  blockModelExtent,
  parentBlockSize,
  blockModelCorners,
  blockModelBounds,
  blockModelOutline2d,
  sameGrid,
} from './blockmodel/blockModelDefinition.js';
export {
  BLOCK_GEOMETRY_KEYS,
  BLOCK_INDEX_KEYS,
  blockAttributeKeys,
  attachBlockIndices,
  attachBlockCentroids,
  createBlockModel,
  buildBlockOccupancy,
  findBlockAt,
  sampleBlocksAt,
  blockVolume,
  blockModelVolume,
  selectBlocks,
  clipBlocks,
  blockModelTonnage,
  gradeTonnage,
  regularizeBlocks,
  aggregateToParentBlocks,
  validateBlockModel,
  diffBlockModels,
} from './blockmodel/blockModel.js';
export { SectionHelper, SliceHelper } from './viz/sectionSliceHelpers.js';

export {
  DEFAULT_LOD_BREAKPOINTS,
  BASE_PIXELS_PER_METRE,
  selectPhotoLodUrl,
  sortPhotosByDepth,
  groupPhotosBySet,
  buildDepthMarkers,
  depthMarkerInterval,
  depthIntervalToPixels,
  buildTrayPhotos,
  defaultTrayFilename,
} from './viz/corePhotoViz.js';

export { default as CorePhotoTable } from './viz/CorePhotoTable.jsx';
export { CorePhotoViewer } from './viz/CorePhotoViewer.jsx';

// --- Grade blocks ---
export {
  loadGradeBlocksFromJson,
  gradeBlockToThreeGeometry,
  addGradeBlocksToScene,
} from './grade_blocks/gradeBlockLoader.js';

// --- 3D IDW interpolation ---
export {
  buildInterpSamplesFromAssays,
} from './interpolation/InterpSamplePoint.js';

export {
  computeVolumeBounds,
  buildVolumeBoundsFromMinMax,
} from './interpolation/computeVolumeBounds.js';

export {
  SpatialHash3D,
} from './interpolation/SpatialHash3D.js';

export {
  IDWSampler,
} from './interpolation/IDWSampler.js';

export {
  buildVoxelGrid,
  voxelGridStats,
} from './interpolation/buildVoxelGrid.js';

export {
  IDWVolumeRenderer,
} from './renderers/IDWVolumeRenderer.js';

export {
  IDWVolumeLayer,
} from './layers/IDWVolumeLayer.js';

export { listGeophysicsOperations, describeGeophysicsOperation, geophysicsWorkflowSchema, magneticGridRecipe, validateGeophysicsWorkflow, runGeophysicsWorkflow } from './data/geophysicsWorkflows.js';

export { createGeophysicsObservations, geophysicsObservationSchema, describeGeophysicsObservationQc, qcGeophysicsObservations } from './data/geophysicsObservations.js';

export { describeGeophysicsGridding, gridGeophysicsObservations, crossValidateGeophysicsGridding } from './data/geophysicsGridding.js';

export { describeGeophysicsAlignment, alignGeophysicsRaster, matchGeophysicsRaster } from './data/geophysicsAlignment.js';

export { describeGeophysicsEquivalentSources } from './data/geophysicsEquivalentSources.js';

export { describeGeophysicsCorrections, inspectGeophysicsCorrections, declareGeophysicsCorrections, correctGeophysicsMagneticBase, correctGeophysicsMagneticLag, correctGeophysicsMagneticHeading } from './data/geophysicsCorrections.js';

export { describeGeophysicsIgrf } from './data/geophysicsIgrf.js';

export { describeGeophysicsCrossovers, analyzeGeophysicsCrossovers, levelGeophysicsMagneticLines } from './data/geophysicsCorrections.js';

export { describeGeophysicsReprojection, reprojectGeophysicsObservations } from './data/geophysicsCorrections.js';

export { describeGeophysicsObservationWorkflow, validateGeophysicsObservationWorkflow, runGeophysicsObservationWorkflow, magneticObservationRecipe } from './data/geophysicsObservationWorkflows.js';

export { describeGeophysicsNormalGravity } from './data/geophysicsNormalGravity.js';

export {describeGeophysicsGravityTemporal,applyGeophysicsGravityTide,correctGeophysicsGravityDrift,analyzeGeophysicsGravityRepeats} from './data/geophysicsGravityTemporal.js';

export {describeGeophysicsGravityTopography} from './data/geophysicsGravityTopography.js';

export {describeGeophysicsRadiometrics,stackGeophysicsRadiometricGrids,calculateGeophysicsRadiometricRatios,createGeophysicsRadiometricTernary} from './data/geophysicsRadiometrics.js';

export {describeGeophysicsMicrolevelling,estimateGeophysicsMagneticMicrolevelling,microlevelGeophysicsMagneticGrid} from './data/geophysicsMicrolevelling.js';

export {describeGeophysicsSpectrum,analyzeGeophysicsGridSpectrum} from './data/geophysicsSpectrum.js';

export {describeGeophysicsRegionalTrend,fitGeophysicsRegionalTrend} from './data/geophysicsRegional.js';

export {describeGeophysicsGravityForward,calculateGeophysicsGravityForward} from './data/geophysicsGravityForward.js';

export {describeGeophysicsMagneticForward,calculateGeophysicsMagneticForward} from './data/geophysicsMagneticForward.js';

export {describeGeophysicsGravityPrisms,validateGeophysicsGravityPrisms} from './data/geophysicsGravityPrisms.js';

export {describeGeophysicsMagneticPrisms,validateGeophysicsMagneticPrisms} from './data/geophysicsMagneticPrisms.js';

export {describeGeophysicsMisfit,calculateGeophysicsMisfit} from './data/geophysicsMisfit.js';

export {describeGeophysicsBlockForward,prepareGeophysicsBlockForward} from './data/geophysicsBlockForward.js';

export {describeGeophysicsDensityInversion,validateGeophysicsDensityInversion} from './data/geophysicsInversion.js';

export {describeGeophysicsSusceptibilityInversion,validateGeophysicsSusceptibilityInversion} from './data/geophysicsInversion.js';

export {describeGeophysicsMagneticVectorInversion,validateGeophysicsMagneticVectorInversion} from './data/geophysicsInversion.js';

export {describeGeophysicsPotentialFieldOperator,validateGeophysicsPotentialFieldOperator,describeGeophysicsPotentialFieldGridInversion,validateGeophysicsPotentialFieldGridInversion} from './data/geophysicsPotentialFieldOperator.js';

export {describeGeophysicsExactTmiOperator,validateGeophysicsExactTmiOperator,describeGeophysicsExactTmiInversion,validateGeophysicsExactTmiInversion} from './data/geophysicsExactTmi.js';

export {describeGeophysicsSparsePotentialFieldInversion,validateGeophysicsSparsePotentialFieldInversion} from './data/geophysicsSparseInversion.js';

export {describeGeophysicsPotentialFieldEnsemble,validateGeophysicsPotentialFieldEnsemble} from './data/geophysicsModelEnsembles.js';
export {describeGeophysicsProcessingEnsemble,validateGeophysicsProcessingEnsemble} from './data/geophysicsProcessingEnsembles.js';

export {describeGeophysicsRawRadiometrics,validateGeophysicsRawRadiometrics,processGeophysicsRawRadiometrics} from './data/geophysicsRawRadiometrics.js';
