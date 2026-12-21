/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const packageJson = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const publishedEntries = {
  './geophysics': ['dist/geophysics.js', 'types/geophysics.d.ts'],
  './extent': ['dist/extent.js', 'types/extent.d.ts'],
  './tool-ui': ['dist/tool-ui.js', 'types/tool-ui.d.ts'],
  './tool-ui/contracts': ['dist/tool-ui-contracts.js', 'types/tool-ui-contracts.d.ts'],
  './tool-ui/registry': ['dist/tool-ui-registry.js', 'types/tool-ui-registry.d.ts'],
  './assistant-ui': ['dist/assistant-ui.js', 'types/assistant-ui.d.ts'],
  './tool-ui/mount': ['dist/tool-ui-mount.js', 'types/tool-ui-mount.d.ts'],
};

for (const [entry, [runtime, types]] of Object.entries(publishedEntries)) {
  assert.equal(packageJson.exports[entry].import, `./${runtime}`);
  assert.equal(packageJson.exports[entry].types, `./${types}`);
  readFileSync(resolve(root, runtime));
  readFileSync(resolve(root, types));
}

for (const clientEntry of ['dist/tool-ui.js', 'dist/tool-ui-registry.js', 'dist/tool-ui-mount.js', 'dist/assistant-ui.js']) {
  assert.match(readFileSync(resolve(root, clientEntry), 'utf8').slice(0, 80), /"use client";/);
}

// Rendering a 2D Tool UI through the contract registry must not load three.js:
// the 3D scene and raster viewer are loaded on demand. Walk the static
// imports (including side-effect imports) of the entries that expose the
// registry without direct component exports, and check none reach three.
function staticImportGraph(entry) {
  const seen = new Set();
  const external = new Set();
  const queue = [entry];
  const specifiers = /(?:^|[;\n])\s*(?:import\s*(?:[^;"'()]*?\bfrom\s*)?|export\s[^;"']*?\bfrom\s*)"([^"]+)"/g;
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const source = readFileSync(resolve(root, 'dist', file), 'utf8');
    for (const [, specifier] of source.matchAll(specifiers)) {
      if (specifier.startsWith('./')) queue.push(specifier.slice(2));
      else external.add(specifier);
    }
  }
  return external;
}
for (const entry of ['assistant-ui.js', 'tool-ui-registry.js', 'tool-ui-mount.js']) {
  const staticImports = staticImportGraph(entry);
  assert(staticImports.has('react'), `static import walk found no imports in ${entry}`);
  for (const specifier of staticImports) {
    assert(
      specifier !== 'three' && !specifier.startsWith('three/') && specifier !== 'three-viewport-gizmo',
      `${entry} statically imports ${specifier}; the 3D scene must load on demand`,
    );
  }
}

// Every package the build imports, statically or on demand, is declared;
// and entries other than the Tool UI ones never reach the optional peers.
function importGraph(entry) {
  const seen = new Set();
  const external = new Set();
  const queue = [entry];
  const specifiers = /(?:(?:^|[;\n])\s*(?:import\s*(?:[^;"'()]*?\bfrom\s*)?|export\s[^;"']*?\bfrom\s*)|\bimport\s*\(\s*)"([^"]+)"/g;
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const source = readFileSync(resolve(root, 'dist', file), 'utf8');
    for (const [, specifier] of source.matchAll(specifiers)) {
      if (specifier.startsWith('./')) queue.push(specifier.slice(2));
      else external.add(specifier);
    }
  }
  return external;
}
const packageName = (specifier) => specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/');
const pkg = packageJson;
const declared = new Set([...Object.keys(pkg.dependencies || {}), ...Object.keys(pkg.peerDependencies || {})]);
const optionalPeers = Object.entries(pkg.peerDependenciesMeta || {}).filter(([, meta]) => meta.optional).map(([name]) => name);
assert(optionalPeers.includes('zod'), 'zod should be an optional peer');
// Only baselode/tool-ui/mount creates a React root; nothing else needs react-dom.
assert(optionalPeers.includes('react-dom'), 'react-dom should be an optional peer');
const entryFiles = Object.values(pkg.exports)
  .map((target) => (typeof target === 'string' ? target : target.import))
  .filter((target) => target?.startsWith('./dist/') && target.endsWith('.js'))
  .map((target) => target.slice('./dist/'.length));
for (const entry of entryFiles) {
  for (const specifier of importGraph(entry)) {
    assert(declared.has(packageName(specifier)), `${entry} imports ${specifier}, which package.json does not declare`);
  }
}
for (const entry of ['baselode.js', 'extent.js', 'geophysics.js']) {
  for (const specifier of importGraph(entry)) {
    assert(!optionalPeers.includes(packageName(specifier)), `${entry} reaches optional peer ${specifier}`);
  }
}
// The app passes MapLibre in (setBaselodeMapLibre): an import of it, even in
// a lazily loaded chunk, would fail to build in apps that do not install it.
for (const entry of entryFiles) {
  for (const specifier of importGraph(entry)) {
    assert(packageName(specifier) !== 'maplibre-gl', `${entry} reaches maplibre-gl, which apps pass to setBaselodeMapLibre`);
  }
}
for (const entry of entryFiles.filter((file) => file !== 'tool-ui-mount.js')) {
  for (const specifier of importGraph(entry)) {
    assert(packageName(specifier) !== 'react-dom', `${entry} reaches react-dom, which only baselode/tool-ui/mount needs`);
  }
}

// One copy of the Tool UI host theme context, shared by baselode/tool-ui,
// baselode/tool-ui/registry and baselode/assistant-ui: a second copy would
// make the toolkit's theme option invisible to the widgets.
const themeCopies = readdirSync(resolve(root, 'dist'))
  .filter((file) => file.endsWith('.js'))
  .filter((file) => readFileSync(resolve(root, 'dist', file), 'utf8').includes('Unsupported Baselode Tool UI theme'));
assert.equal(themeCopies.length, 1, `Tool UI host theme is bundled in ${themeCopies.join(', ')}`);

const contracts = await import(pathToFileURL(resolve(root, 'dist/tool-ui-contracts.js')));
const kindCount = Object.keys(contracts.BASELODE_TOOL_UI_KINDS).length;
assert.equal(Object.keys(contracts.BASELODE_TOOL_UI_SCHEMA_CONTRACTS).length, kindCount);
const toolDefinitions = contracts.getBaselodeToolDefinitions();
assert.equal(toolDefinitions.length, kindCount);
assert(toolDefinitions.every((d) => d.description && d.inputSchema.type === 'object'));
assert.equal(contracts.BASELODE_TOOL_UI_SIZE_LIMITS['strip-log'].points, 1000);
assert.equal(contracts.sampleBaselodeToolUiRows([1, 2, 3], 2).length, 2);

const extentModule = await import(pathToFileURL(resolve(root, 'dist/extent.js')));
const extent = extentModule.Extent.fromBbox([118, -32, 120, -30]);
assert.deepEqual(extent.center(), [119, -31]);
assert.equal(extentModule.DEFAULT_EXTENT_CRS, 'EPSG:4326');

const geophysics = await import(pathToFileURL(resolve(root, 'dist/geophysics.js')));
assert.equal(geophysics.listGeophysicsOperations().length, 15);
const workflowGrid = geophysics.createGeophysicsRaster({
  data: [[1, 2], [3, 4]], transform: [10, 0, 0, 0, -10, 20],
  metadata: { field_type: 'magnetic_anomaly', units: ['nT'], crs_units: 'm' },
});
assert.equal(geophysics.runGeophysicsWorkflow(geophysics.magneticGridRecipe(), { magnetic: workflowGrid }).state, 'ok');

const observations = geophysics.createGeophysicsObservations({
  records: [{ id: 'a', x: 1, y: 2, values: { mag: 10 } }],
  channels: { mag: { field_type: 'magnetic_total_field', units: 'nT' } }, crs_units: 'm',
});
assert.equal(geophysics.qcGeophysicsObservations(observations).state, 'ok');
assert.equal(geophysics.describeGeophysicsObservationQc().version, 1);

const gridReport = geophysics.gridGeophysicsObservations(observations, {
  channels: ['mag'], radius: 5, duplicate_policy: 'mean', elevation_policy: 'ignore',
  bounds: [0, 1, 2, 3], shape: [1, 1],
});
assert.equal(gridReport.state, 'ok');
assert.equal(gridReport.artifacts.grid.data[0][0][0], 10);
assert.equal(geophysics.describeGeophysicsGridding().version, 1);

assert.equal(geophysics.describeGeophysicsAlignment().version, 1);
const alignmentSource = geophysics.createGeophysicsRaster({
  data: [[1, 2], [3, 4]], crs: 'EPSG:28350', transform: [10, 0, 0, 0, -10, 20],
  metadata: { field_type: 'magnetic_anomaly', units: ['nT'] },
});
const alignment = geophysics.matchGeophysicsRaster(alignmentSource, alignmentSource, { method: 'bilinear', value_kind: 'continuous' });
assert.equal(alignment.state, 'ok');
assert.deepEqual(alignment.artifacts.raster.data, alignmentSource.data);
assert.equal(typeof geophysics.alignGeophysicsRaster, 'function');

assert.equal(geophysics.describeGeophysicsEquivalentSources().execution.javascript, 'contract_only');
assert.equal(geophysics.describeGeophysicsEquivalentSources().request_schema.properties.version.const, 1);

assert.equal(geophysics.describeGeophysicsCorrections().version, 1);
const correctionSurvey = { records: [{ id: 's', time: 0, values: { mag: 100 } }], channels: { mag: { field_type: 'magnetic_total_field', units: 'nT' } }, metadata: { corrections: { diurnal: 'unapplied' } } };
const correctionBase = { records: [{ id: 'b', time: 0, station_id: 'BASE', values: { base: 1001 } }], channels: { base: { field_type: 'magnetic_total_field', units: 'nT' } }, metadata: { corrections: { diurnal: 'unapplied' } } };
const correctedBase = await geophysics.correctGeophysicsMagneticBase(correctionSurvey, correctionBase, { channel: 'mag', base_channel: 'base', reference: 1000, max_gap: 10, event_id: 'base-1', evidence: 'synthetic', clock_policy: 'synchronized' });
assert.equal(correctedBase.state, 'ok');
assert.equal(correctedBase.observations.records[0].values.mag, 99);
assert.equal((await geophysics.inspectGeophysicsCorrections(correctedBase.observations)).state, 'ok');

const lagSurvey = { records: [{ id: 'a', line_id: 'L', time: 0, values: { mag: 100 } }, { id: 'b', line_id: 'L', time: 1, values: { mag: 102 } }], channels: { mag: { field_type: 'magnetic_total_field', units: 'nT' } }, metadata: { corrections: { lag: 'unapplied' } } };
const lagged = await geophysics.correctGeophysicsMagneticLag(lagSurvey, { channel: 'mag', lag_seconds: .5, max_gap: 1, unsupported_policy: 'mask', event_id: 'lag-1', evidence: 'synthetic', clock_policy: 'synchronized' });
assert.equal(lagged.state, 'ok');
assert.deepEqual(lagged.observations.records.map((row) => row.values.mag), [101, null]);
assert.deepEqual(lagged.ledger.entries.at(-1).masked_records, [{ id: 'b', value: 102 }]);
assert.equal((await geophysics.inspectGeophysicsCorrections(lagged.observations)).state, 'ok');

const headingSurvey = { records: [{ id: 'a', values: { mag: 102 }, extra: { sensor_heading: 0 } }, { id: 'b', values: { mag: 98 }, extra: { sensor_heading: 180 } }], channels: { mag: { field_type: 'magnetic_total_field', units: 'nT' } }, metadata: { corrections: { heading: 'unapplied' }, heading: { key: 'sensor_heading', units: 'degrees', reference: 'true_north', positive: 'clockwise' } } };
const headingCorrected = await geophysics.correctGeophysicsMagneticHeading(headingSurvey, { channel: 'mag', heading_key: 'sensor_heading', heading_reference: 'true_north', calibration_id: 'synthetic', calibration: [{ heading_degrees: 0, bias_nT: 2 }, { heading_degrees: 180, bias_nT: -2 }], max_heading_gap: 180, bias_convention: 'observed_minus_reference', event_id: 'heading-1', evidence: 'synthetic' });
assert.equal(headingCorrected.state, 'ok');
assert.deepEqual(headingCorrected.observations.records.map((row) => row.values.mag), [100, 100]);
assert.equal((await geophysics.inspectGeophysicsCorrections(headingCorrected.observations)).state, 'ok');

const tieSurvey = { channels: { mag: { field_type: 'magnetic_anomaly', units: 'nT' } }, crs: 'LOCAL', crs_units: 'm', metadata: { corrections: { levelling: 'unapplied' } }, records: [{ id: 'a0', line_id: 'A', x: 0, y: -1, values: { mag: 105 } }, { id: 'a1', line_id: 'A', x: 0, y: 1, values: { mag: 105 } }, { id: 'r0', line_id: 'R', x: -1, y: 0, values: { mag: 100 } }, { id: 'r1', line_id: 'R', x: 1, y: 0, values: { mag: 100 } }] };
const crossingOptions = { channel: 'mag', max_segment_length: 10, min_crossing_angle: 30, intersection_tolerance: 1e-6, elevation_policy: 'ignore', max_height_difference: null };
assert.equal((await geophysics.analyzeGeophysicsCrossovers(tieSurvey, crossingOptions)).crossovers[0].difference, 5);
const tied = await geophysics.levelGeophysicsMagneticLines(tieSurvey, { ...crossingOptions, reference_lines: ['R'], target_lines: ['A'], min_crossovers: 1, min_reference_lines: 1, max_abs_correction: 10, max_rms_residual: 0, event_id: 'tie-1', evidence: 'synthetic' });
assert.equal(tied.state, 'ok');
assert.deepEqual(tied.observations.records.map((row) => row.values.mag), [100, 100, 100, 100]);
assert.equal((await geophysics.inspectGeophysicsCorrections(tied.observations)).state, 'ok');
assert.equal(geophysics.describeGeophysicsCrossovers().version, 1);

const npmCache = mkdtempSync(join(tmpdir(), 'baselode-pack-'));
let pack;
try {
  pack = JSON.parse(execFileSync(
    'npm',
    ['pack', '--ignore-scripts', '--dry-run', '--json'],
    {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, npm_config_cache: npmCache },
    },
  ));
} finally {
  rmSync(npmCache, { recursive: true, force: true });
}
const files = new Set(pack[0].files.map(({ path }) => path));
for (const [runtime, types] of Object.values(publishedEntries)) {
  assert(files.has(runtime), `${runtime} is missing from npm pack output`);
  assert(files.has(types), `${types} is missing from npm pack output`);
}
assert(files.has('dist/style.css'));
assert(files.has('src/tool-ui/style.css'));

// Consumers import only the published Tool UI stylesheet, so it repeats the
// geophysics raster viewer's rules; fail when the two drift apart.
const toolUiCss = readFileSync(join(root, 'src/tool-ui/style.css'), 'utf8');
const rasterRules = readFileSync(join(root, 'src/viz/GeophysicsRasterViewer.css'), 'utf8')
  .split('\n')
  .filter((line) => line.startsWith('.'));
assert(rasterRules.length > 5, 'GeophysicsRasterViewer.css rules not found');
for (const rule of rasterRules) {
  assert(toolUiCss.includes(rule), `src/tool-ui/style.css is missing a raster viewer rule: ${rule}`);
}

// The Tool UI stylesheet's palette fallbacks are baselode_style.json's light
// and dark palettes; fail when they drift apart.
const stylePalettes = JSON.parse(readFileSync(join(root, 'src/data/baselode_style.json'), 'utf8')).palettes;
const cssFallbacks = new Map();
for (const [, name, value] of toolUiCss.matchAll(/var\(\s*--baselode-tool-([a-z0-9-]+)\s*,\s*([^)]+?)\s*\)/g)) {
  cssFallbacks.set(name, (cssFallbacks.get(name) || new Set()).add(value.toLowerCase()));
}
for (const [scheme, palette] of Object.entries({ light: stylePalettes.light, dark: stylePalettes.dark })) {
  for (const key of ['bg', 'panel', 'ink', 'ink_soft', 'grid', 'line', 'accent', 'muted_1', 'muted_2', 'muted_3', 'primary']) {
    const name = key.replace('_', '-');
    const value = (palette[key] || palette.accent).toLowerCase();
    assert(cssFallbacks.get(name)?.has(value),
      `src/tool-ui/style.css: --baselode-tool-${name} has no ${scheme} fallback ${value} (baselode_style.json)`);
  }
}
assert(files.has('README.md'));

assert.equal(geophysics.describeGeophysicsIgrf().model.model, 'IGRF14');
assert.equal(geophysics.describeGeophysicsIgrf().execution.install, "pip install 'baselode[magnetics]'");

console.log('Published Extent, geophysics and Tool UI contracts are present, importable, and typed.');

const projectionSource = geophysics.createGeophysicsObservations({crs:'EPSG:4326',crs_units:'degree',channels:{mag:{field_type:'magnetic_total_field',units:'nT'}},records:[{id:'anchor',x:117,y:0,values:{mag:50000}}]});
const projected = await geophysics.reprojectGeophysicsObservations(projectionSource,{target_crs:'EPSG:32750',datum_policy:'backend',event_id:'project',evidence:'synthetic anchor'});
assert.equal(projected.state,'ok');
assert.ok(Math.abs(projected.observations.records[0].x-500000)<1e-7);
assert.equal(projected.observations.records[0].y,10000000);
assert.equal((await geophysics.inspectGeophysicsCorrections(projected.observations)).state,'ok');
assert.equal(geophysics.describeGeophysicsReprojection().version,1);

const observationExample = JSON.parse(readFileSync(resolve(root,'../../../test/data/geophysics_crossovers_reference.json'),'utf8'));
const observationRun = await geophysics.runGeophysicsObservationWorkflow(geophysics.magneticObservationRecipe(),{survey:observationExample.survey});
assert.equal(observationRun.state,'ok',JSON.stringify(observationRun.issues));
assert.deepEqual(observationRun.artifacts.grid.data,[[[134,146],[104,116]]]);
assert.equal(geophysics.describeGeophysicsObservationWorkflow().version,1);
assert.equal((await geophysics.inspectGeophysicsCorrections(observationRun.artifacts.corrected)).state,'ok');

assert.equal(geophysics.describeGeophysicsNormalGravity().models.WGS84.backend_version,'0.6.0');

const gravityTemporalExample=JSON.parse(readFileSync(resolve(root,'../../../test/data/gravity_temporal_reference.json'),'utf8'));
const gravityTide=await geophysics.applyGeophysicsGravityTide(gravityTemporalExample.survey,gravityTemporalExample.tide_options);
assert.equal(gravityTide.state,'ok',JSON.stringify(gravityTide.issues));
const gravityDrift=await geophysics.correctGeophysicsGravityDrift(gravityTide.observations,gravityTemporalExample.drift_options);
assert.equal(gravityDrift.state,'ok',JSON.stringify(gravityDrift.issues));
assert.deepEqual(gravityDrift.observations.records.map(row=>row.values.g),gravityTemporalExample.expected_values);
assert.equal(geophysics.describeGeophysicsGravityTemporal().version,1);

assert.equal(geophysics.describeGeophysicsGravityTopography().models.gravity_bouguer.algorithm,'infinite_land_plate_v1');
const topographyReplay=JSON.parse(readFileSync(resolve(root,'../../../test/data/gravity_topography_ledger_reference.json'),'utf8'));
assert.equal((await geophysics.inspectGeophysicsCorrections(topographyReplay.terrain_observations)).state,'ok');

const radioExample=JSON.parse(readFileSync(resolve(root,'../../../test/data/radiometrics_reference.json'),'utf8'));
const radioStack=geophysics.createGeophysicsRaster({...radioExample,bandNames:radioExample.band_names});
assert.deepEqual(geophysics.calculateGeophysicsRadiometricRatios(radioStack,radioExample.ratio_options).data,radioExample.expected_ratios);
assert.deepEqual(geophysics.createGeophysicsRadiometricTernary(radioStack,radioExample.ternary_options).data,radioExample.expected_ternary);
assert.equal(geophysics.describeGeophysicsRadiometrics().version,1);

assert.equal(geophysics.describeGeophysicsMicrolevelling().version,1);
const microGrid=geophysics.createGeophysicsRaster({data:Array.from({length:64},()=>Array.from({length:64},(_,col)=>7+Math.cos(2*Math.PI*(col+.5)/8))),transform:[1,0,0,0,-1,64],crs:'EPSG:32750',metadata:{field_type:'magnetic_anomaly',units:['nT'],crs_units:'m',grid_corrections:{magnetic_levelling:'applied',magnetic_microlevelling:'unapplied'}}});
const microOptions={flight_azimuth:0,line_spacing:4,along_line_wavelength:32,across_line_wavelength:16,max_abs_correction:5,protected_bounds:[],edge_margin_cells:8,min_training_fraction:.5,reference_policy:'caller_verified',evidence:'analytic verified grid',geology_policy:'directional_overlap_acknowledged'};
const microEstimate=geophysics.estimateGeophysicsMagneticMicrolevelling(microGrid,microOptions),microCorrected=geophysics.microlevelGeophysicsMagneticGrid(microGrid,microOptions);
assert.equal(microEstimate.metadata.field_type,'other');
assert.ok(Math.abs(microCorrected.data[0][16][16]-(7+.0625*Math.cos(2*Math.PI*16.5/8)))<1e-10);
assert.throws(()=>geophysics.microlevelGeophysicsMagneticGrid(microCorrected,microOptions));

const spectrumExample=JSON.parse(readFileSync(resolve(root,'../../../test/data/spectrum_example.json'),'utf8'));
const spectrumGrid=geophysics.createGeophysicsRaster(spectrumExample.raster);
const spectrumReport=geophysics.analyzeGeophysicsGridSpectrum(spectrumGrid,spectrumExample.options);
assert.equal(spectrumReport.state,'ok',JSON.stringify(spectrumReport.issues));
assert.ok(Math.abs(spectrumReport.diagnostics.spectral_total_power-6.5)<1e-10);
assert.equal(geophysics.describeGeophysicsSpectrum().version,1);
const spectrumWorkflow=await geophysics.runGeophysicsObservationWorkflow(spectrumExample.workflow,{survey:spectrumExample.survey});
assert.equal(spectrumWorkflow.state,'ok',JSON.stringify(spectrumWorkflow.issues));
assert.ok(Math.abs(spectrumWorkflow.artifacts.spectrum.diagnostics.spectral_total_power-6.5)<1e-10);

const regionalExample=JSON.parse(readFileSync(resolve(root,'../../../test/data/regional_example.json'),'utf8'));
const regionalReport=geophysics.fitGeophysicsRegionalTrend(geophysics.createGeophysicsRaster(regionalExample.raster),regionalExample.options);
assert.equal(regionalReport.state,'ok',JSON.stringify(regionalReport.issues));
assert.ok(Math.abs(regionalReport.model.coefficients[0]-regionalExample.expected_constant)<1e-8);
assert.equal(geophysics.describeGeophysicsRegionalTrend().version,1);
const regionalRecipe=await geophysics.runGeophysicsObservationWorkflow(regionalExample.workflow,{survey:regionalExample.survey});
assert.equal(regionalRecipe.state,'ok',JSON.stringify(regionalRecipe.issues));
assert.ok(Math.abs(regionalRecipe.artifacts.spectrum.diagnostics.spectral_total_power-1093.75)<1e-7);

const gravityForwardExample=JSON.parse(readFileSync(resolve(root,'../../../test/data/gravity_forward_example.json'),'utf8'));
const gravityForward=geophysics.calculateGeophysicsGravityForward(gravityForwardExample);
assert.equal(gravityForward.state,'ok',JSON.stringify(gravityForward.issues));
assert.ok(Math.abs(gravityForward.fields[0].g_down-6.6743)<1e-12);
assert.ok(Math.abs(gravityForward.fields[0].potential+.066743)<1e-14);
assert.equal(gravityForward.sensitivities[0].field_units.g_down,'(mGal)/(kg)');
assert.deepEqual(geophysics.calculateGeophysicsGravityForward(gravityForward.request).fields,gravityForward.fields);
assert.equal(geophysics.describeGeophysicsGravityForward().version,1);

const magneticForwardExample=JSON.parse(readFileSync(resolve(root,'../../../test/data/magnetic_forward_example.json'),'utf8'));
const magneticForward=geophysics.calculateGeophysicsMagneticForward(magneticForwardExample);
assert.equal(magneticForward.state,'ok',JSON.stringify(magneticForward.issues));
assert.ok(Math.abs(magneticForward.fields[0].bz_up-.19999999997359344)<1e-14);
assert.equal(magneticForward.sensitivities.length,3);
assert.equal(magneticForward.sensitivities[0].field_units.bx,'nT/(A*m^2)');
assert.deepEqual(geophysics.calculateGeophysicsMagneticForward(magneticForward.request).fields,magneticForward.fields);
assert.equal(geophysics.describeGeophysicsMagneticForward().version,1);

const prismExample=JSON.parse(readFileSync(resolve(root,'../../../test/data/gravity_prisms_example.json'),'utf8'));
const prismValidation=geophysics.validateGeophysicsGravityPrisms(prismExample);
assert.equal(prismValidation.state,'ok',JSON.stringify(prismValidation.issues));
assert.deepEqual(prismValidation.request,prismExample);
assert.equal(geophysics.describeGeophysicsGravityPrisms().execution.kernel_backend_version,'0.3.2');
assert.equal(geophysics.describeGeophysicsGravityPrisms().execution.javascript,'native_request_validation_only');

const magneticPrismExample=JSON.parse(readFileSync(resolve(root,'../../../test/data/magnetic_prisms_example.json'),'utf8'));
const magneticPrismValidation=geophysics.validateGeophysicsMagneticPrisms(magneticPrismExample);
assert.equal(magneticPrismValidation.state,'ok',JSON.stringify(magneticPrismValidation.issues));
assert.deepEqual(magneticPrismValidation.request,magneticPrismExample);
assert.equal(geophysics.describeGeophysicsMagneticPrisms().model.vacuum_magnetic_permeability,1.25663706127e-6);
assert.equal(geophysics.describeGeophysicsMagneticPrisms().execution.javascript,'native_request_validation_only');

const misfitExample=JSON.parse(readFileSync(resolve(root,'../../../test/data/misfit_example.json'),'utf8'));
const misfitReport=geophysics.calculateGeophysicsMisfit(misfitExample);
assert.equal(misfitReport.state,'ok',JSON.stringify(misfitReport.issues));
assert.equal(misfitReport.summary.statistics.sse,21);assert.equal(misfitReport.summary.statistics.chi_squared,3);
assert.deepEqual(geophysics.calculateGeophysicsMisfit(misfitReport.request).rows,misfitReport.rows);
assert.equal(geophysics.describeGeophysicsMisfit().version,1);
