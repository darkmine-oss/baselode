/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import * as THREE from 'three';
import { AZIMUTH, DIP } from '../data/datamodel.js';
import { computeStructuralPositions } from '../data/structuralPositions.js';
import { syncSelectables } from './sceneSelectables.js';
import { applySelection } from './selectionGlow.js';

const DEFAULT_COLOR_MAP = {
  bedding: '#2563eb',
  foliation: '#16a34a',
  joint: '#9333ea',
  fault: '#dc2626',
  vein: '#f59e0b',
  'shear zone': '#0ea5e9',
  'fault zone': '#ef4444',
};

/**
 * Resolve a color string for a structure type from a color map.
 * @private
 * @param {string|null} structureType
 * @param {Object|null} colorMap
 * @returns {number} THREE.js hex color integer
 */
function resolveColor(structureType, colorMap) {
  const map = colorMap || DEFAULT_COLOR_MAP;
  const key = (structureType || '').toLowerCase().trim();
  const hex = map[key] || '#888888';
  return new THREE.Color(hex).getHex();
}

/**
 * Compute a disc plane normal vector from dip and azimuth in ENU coordinates.
 *
 * Convention: azimuth is clockwise from North, dip is measured from horizontal.
 * The normal points upward (positive Z in elevation-positive convention).
 *
 * @param {number} dip - Dip angle in degrees [0, 90]
 * @param {number} azimuth - Dip direction azimuth in degrees [0, 360)
 * @returns {THREE.Vector3} Unit normal vector in ENU coordinates
 */
export function dipAzimuthToNormal(dip, azimuth) {
  const dipRad = (dip * Math.PI) / 180;
  const azRad = (azimuth * Math.PI) / 180;
  return new THREE.Vector3(
    Math.sin(azRad) * Math.sin(dipRad),  // East component
    Math.cos(azRad) * Math.sin(dipRad),  // North component
    Math.cos(dipRad)                       // Up component
  ).normalize();
}

/**
 * Build Three.js discs for structural measurements.
 *
 * Each structural measurement with valid 3D coordinates is rendered as a
 * thin cylinder (disc) oriented perpendicular to the plane normal derived
 * from the dip/azimuth values. All discs are one `THREE.InstancedMesh` (one
 * draw call) with a colour per instance; instance transforms are relative
 * to the mesh's position (the first disc), so large map coordinates keep
 * their precision.
 *
 * The mesh's `userData.structures[i]` holds the hover/picking data of
 * measurement `i`; use {@link structuralDiscAt} to read the measurement at
 * a raycast hit's `instanceId`. Transparent discs are drawn back to front:
 * call {@link sortStructuralDiscs} with the camera before rendering after
 * the camera moves (Baselode3DScene does this).
 *
 * @param {Array<Object>} structures - Each row must have x/easting, y/northing, z/elevation,
 *                                     dip, and azimuth fields.
 * @param {Object} opts
 * @param {number} [opts.radius=5] - Disc radius in scene units
 * @param {number} [opts.discThickness=0.2] - Disc thickness in scene units
 * @param {number} [opts.opacity=0.7] - Material opacity [0, 1]
 * @param {number} [opts.segments=32] - Cylinder radial segments (higher = smoother)
 * @param {Object|null} [opts.colorMap] - Map from defect string to hex color string
 * @returns {THREE.Group} Group containing one InstancedMesh of the valid
 *   measurements (no children when there are none)
 */
export function buildStructuralDiscs(structures, opts = {}) {
  const {
    radius = 5,
    discThickness = 0.2,
    opacity = 0.7,
    segments = 32,
    colorMap = null,
  } = opts;

  const group = new THREE.Group();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const discs = [];

  for (const s of structures) {
    const xVal = s.x != null ? s.x : (s.easting != null ? s.easting : null);
    const yVal = s.y != null ? s.y : (s.northing != null ? s.northing : null);
    const zVal = s.z != null ? s.z : (s.elevation != null ? s.elevation : null);

    if (xVal == null || yVal == null || zVal == null) continue;
    if (!Number.isFinite(xVal) || !Number.isFinite(yVal) || !Number.isFinite(zVal)) continue;

    const dipVal = s[DIP] != null ? Number(s[DIP]) : null;
    const azVal = s[AZIMUTH] != null ? Number(s[AZIMUTH]) : null;

    let normal;
    if (s.nx != null && Number.isFinite(s.nx) && s.ny != null && Number.isFinite(s.ny) && s.nz != null && Number.isFinite(s.nz)) {
      normal = new THREE.Vector3(s.nx, s.ny, s.nz).normalize();
    } else {
      if (dipVal == null || azVal == null || !Number.isFinite(dipVal) || !Number.isFinite(azVal)) continue;
      normal = dipAzimuthToNormal(dipVal, azVal);
    }

    discs.push({
      position: new THREE.Vector3(xVal, yVal, zVal),
      // CylinderGeometry default axis is Y; rotate so Y aligns with normal
      quaternion: new THREE.Quaternion().setFromUnitVectors(yAxis, normal),
      color: resolveColor(s['structure_type'], colorMap),
      data: {
        type: 'structure',
        hole_id: s.hole_id,
        depth: s.depth ?? s.mid,
        structure_type: s['structure_type'],
        dip: dipVal,
        azimuth: azVal,
        comments: s.comments,
      },
    });
  }
  if (!discs.length) return group;

  const geom = backThenFront(new THREE.CylinderGeometry(radius, radius, discThickness, segments, 1, false));
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff, // times each instance's colour
    transparent: true,
    opacity,
    side: THREE.DoubleSide,
  });
  drawBackThenFront(mat);
  const mesh = new THREE.InstancedMesh(geom, mat, discs.length);
  const origin = discs[0].position;
  mesh.position.copy(origin);
  // Discs are spread across the project; the instances, not the shared
  // geometry, bound the mesh (older three.js culls by the geometry alone).
  mesh.frustumCulled = false;

  const n = discs.length;
  const matrices = new Float32Array(n * 16); // per measurement, local to the mesh
  const colors = new Float32Array(n * 3);
  const centres = new Float64Array(n * 3);
  const matrix = new THREE.Matrix4();
  const local = new THREE.Vector3();
  const unit = new THREE.Vector3(1, 1, 1);
  const color = new THREE.Color();
  discs.forEach((d, i) => {
    local.subVectors(d.position, origin);
    matrix.compose(local, d.quaternion, unit);
    matrix.toArray(matrices, i * 16);
    color.setHex(d.color).toArray(colors, i * 3);
    local.toArray(centres, i * 3);
    mesh.setMatrixAt(i, matrix);
    mesh.setColorAt(i, color);
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere?.();

  mesh.userData = {
    type: 'structure',
    isStructuralDiscs: true,
    structures: discs.map((d) => d.data),
    // Draw slot -> measurement index (slots are reordered back to front).
    order: Uint32Array.from({ length: n }, (_, i) => i),
    matrices,
    colors,
    centres,
  };
  group.add(mesh);
  return group;
}

// three.js draws a separate double-sided transparent mesh twice, back faces
// then front faces, so each disc blends its far side under its near side.
// One instanced draw does the same per instance from two copies of the
// geometry, the first keeping only back faces and the second only front
// faces; instances draw in order, so each disc's back is under its front.
function backThenFront(geometry) {
  const vertices = geometry.attributes.position.count;
  const doubled = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    const array = new attribute.array.constructor(attribute.array.length * 2);
    array.set(attribute.array);
    array.set(attribute.array, attribute.array.length);
    doubled.setAttribute(name, new THREE.BufferAttribute(array, attribute.itemSize, attribute.normalized));
  }
  const pass = new Float32Array(vertices * 2);
  pass.fill(1, vertices);
  doubled.setAttribute('baselodeFacePass', new THREE.BufferAttribute(pass, 1));
  const index = geometry.index.array;
  const doubledIndex = new Uint32Array(index.length * 2);
  doubledIndex.set(index);
  for (let i = 0; i < index.length; i += 1) doubledIndex[index.length + i] = index[i] + vertices;
  doubled.setIndex(new THREE.BufferAttribute(doubledIndex, 1));
  geometry.dispose();
  return doubled;
}

function drawBackThenFront(material) {
  material.forceSinglePass = true;
  material.customProgramCacheKey = () => 'baselode-structural-discs';
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'attribute float baselodeFacePass;\nvarying float vBaselodeFacePass;\nvoid main() {\n\tvBaselodeFacePass = baselodeFacePass;');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'varying float vBaselodeFacePass;\nvoid main() {\n\tif ( ( vBaselodeFacePass > 0.5 ) != gl_FrontFacing ) discard;');
  };
}

/**
 * The measurement data at a raycast hit on structural discs.
 * @param {{object: THREE.Object3D, instanceId?: number}} hit
 * @returns {Object|null} the disc's `userData`-style record
 */
export function structuralDiscAt(hit) {
  const ud = hit?.object?.userData;
  if (!ud) return null;
  if (!ud.isStructuralDiscs) return ud;
  if (!Number.isInteger(hit.instanceId)) return null;
  return ud.structures[ud.order[hit.instanceId]] ?? null;
}

/**
 * Reorder a structural disc mesh's instances back to front for `camera`, as
 * three.js orders separate transparent objects (by clip-space depth of their
 * centre, farthest first, ties in creation order).
 *
 * Separate disc meshes also sorted between other transparent objects. Pass
 * `opts.scene` to keep that: the discs are split into runs at the depth of
 * each other visible transparent mesh, line or point cloud in the scene,
 * one instanced draw per run (sibling meshes in the same group, created as
 * needed). Sprites (labels) are not split at: they draw without depth
 * testing, so only which of a sprite and an overlapping disc blends on top
 * can differ.
 *
 * @param {THREE.InstancedMesh} mesh - from {@link buildStructuralDiscs}
 * @param {THREE.Camera} camera
 * @param {object} [opts]
 * @param {THREE.Object3D} [opts.scene] - the scene drawn with the discs
 * @returns {boolean} whether any instances were reordered
 */
export function sortStructuralDiscs(mesh, camera, opts = {}) {
  const ud = mesh?.userData;
  if (!ud?.isStructuralDiscs || !camera) return false;
  const primary = ud.primary || mesh;
  const shared = primary.userData;
  primary.updateWorldMatrix(true, false);
  camera.updateWorldMatrix(true, false);
  const projScreen = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  // Clip-space z of each disc centre, as three.js sorts transparent objects.
  const toClip = new THREE.Matrix4().multiplyMatrices(projScreen, primary.matrixWorld).elements;
  const { centres, matrices, colors } = shared;
  const n = shared.structures.length;
  const depth = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    const x = centres[i * 3];
    const y = centres[i * 3 + 1];
    const z = centres[i * 3 + 2];
    depth[i] = toClip[2] * x + toClip[6] * y + toClip[10] * z + toClip[14];
  }
  const next = Uint32Array.from({ length: n }, (_, i) => i)
    .sort((a, b) => (depth[b] - depth[a]) || (a - b));
  // Runs: split where another transparent object sorts between discs.
  const keys = opts.scene ? transparentSortKeys(opts.scene, projScreen, depth[next[n - 1]], depth[next[0]]) : [];
  const runs = [];
  let start = 0;
  for (const key of keys) {
    let end = start;
    while (end < n && depth[next[end]] > key) end += 1;
    if (end > start) runs.push([start, end]);
    start = end;
  }
  if (start < n) runs.push([start, n]);

  const segments = discSegments(primary, runs.length);
  let changed = false;
  runs.forEach(([from, to], r) => {
    const segment = segments[r];
    const order = next.subarray(from, to);
    const sud = segment.userData;
    const same = sud.order.length === order.length && sud.order.every((v, k) => v === order[k]);
    segment.visible = true;
    if (same) return;
    changed = true;
    const instanceMatrices = segment.instanceMatrix.array;
    const instanceColors = segment.instanceColor?.array;
    for (let k = 0; k < order.length; k += 1) {
      const i = order[k];
      instanceMatrices.set(matrices.subarray(i * 16, i * 16 + 16), k * 16);
      if (instanceColors) instanceColors.set(colors.subarray(i * 3, i * 3 + 3), k * 3);
    }
    sud.order = Uint32Array.from(order);
    segment.count = order.length;
    segment.instanceMatrix.needsUpdate = true;
    if (segment.instanceColor) segment.instanceColor.needsUpdate = true;
    // three.js sorts the run by its bounding sphere's centre: the farthest
    // disc's, so the run draws where that disc would have; the radius
    // still covers every disc, for raycasting.
    const first = order[0];
    const centre = new THREE.Vector3(centres[first * 3], centres[first * 3 + 1], centres[first * 3 + 2]);
    let reach = 0;
    for (let k = 0; k < order.length; k += 1) {
      const i = order[k];
      reach = Math.max(reach, Math.hypot(centres[i * 3] - centre.x, centres[i * 3 + 1] - centre.y, centres[i * 3 + 2] - centre.z));
    }
    if (!primary.geometry.boundingSphere) primary.geometry.computeBoundingSphere();
    segment.boundingSphere = new THREE.Sphere(centre, reach + primary.geometry.boundingSphere.radius);
  });
  for (let r = runs.length; r < segments.length; r += 1) {
    if (segments[r].visible || segments[r].count) changed = true;
    segments[r].visible = false;
    segments[r].count = 0;
    segments[r].userData.order = new Uint32Array(0);
  }
  return changed;
}

// Sort keys (clip-space z, as three.js computes them) of other visible
// transparent meshes, lines and points that fall inside the discs' range,
// farthest first.
function transparentSortKeys(scene, projScreen, nearest, farthest) {
  const keys = [];
  const centre = new THREE.Vector4();
  scene.traverseVisible((object) => {
    if (object.userData?.isStructuralDiscs || object.userData?.isStructuralHighlight) return;
    if (!(object.isMesh || object.isLine || object.isPoints)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    if (!materials.some((m) => m?.transparent && m.visible !== false)) return;
    const sphere = object.boundingSphere !== undefined
      ? (object.boundingSphere || (object.computeBoundingSphere?.(), object.boundingSphere))
      : (object.geometry?.boundingSphere || (object.geometry?.computeBoundingSphere?.(), object.geometry?.boundingSphere));
    if (!sphere) return;
    centre.set(sphere.center.x, sphere.center.y, sphere.center.z, 1).applyMatrix4(object.matrixWorld).applyMatrix4(projScreen);
    if (centre.z < farthest && centre.z > nearest) keys.push(centre.z);
  });
  return keys.sort((a, b) => b - a);
}

// The primary disc mesh and as many sibling run meshes as needed, sharing
// its geometry, material and per-measurement data.
function discSegments(primary, count) {
  const shared = primary.userData;
  if (!shared.segments) shared.segments = [primary];
  const segments = shared.segments;
  while (segments.length < count && primary.parent) {
    const segment = new THREE.InstancedMesh(primary.geometry, primary.material, shared.structures.length);
    segment.position.copy(primary.position);
    segment.frustumCulled = false;
    if (!segment.instanceColor) segment.setColorAt(0, new THREE.Color());
    segment.count = 0;
    segment.userData = {
      type: 'structure',
      isStructuralDiscs: true,
      primary,
      structures: shared.structures,
      order: new Uint32Array(0),
    };
    primary.parent.add(segment);
    segment.updateWorldMatrix(false, false); // pickable before the next render
    segments.push(segment);
  }
  return segments;
}

/**
 * An invisible copy of one structural disc, for the selection outline (the
 * outline pass would otherwise outline every instance). It sits in the
 * discs' group, so it hides with them.
 * @param {object} sceneCtx - Baselode3DScene instance
 * @param {{object: THREE.InstancedMesh, instanceId: number}} hit
 * @returns {THREE.Mesh|null}
 */
export function getStructuralHighlightMesh(sceneCtx, hit) {
  const mesh = hit?.object;
  const group = mesh?.parent;
  if (!mesh?.userData?.isStructuralDiscs || !Number.isInteger(hit.instanceId) || !group) return null;
  let proxy = sceneCtx._structuralHighlightMesh;
  if (!proxy || proxy.geometry !== mesh.geometry || proxy.parent !== group) {
    proxy?.removeFromParent();
    proxy?.material.dispose();
    proxy = new THREE.Mesh(mesh.geometry, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    proxy.matrixAutoUpdate = false;
    proxy.userData.isStructuralHighlight = true;
    sceneCtx._structuralHighlightMesh = proxy;
    group.add(proxy);
  }
  const instance = new THREE.Matrix4();
  mesh.getMatrixAt(hit.instanceId, instance);
  mesh.updateMatrix();
  proxy.matrix.multiplyMatrices(mesh.matrix, instance);
  proxy.matrixWorldNeedsUpdate = true;
  return proxy;
}

// ---------------------------------------------------------------------------
// Scene-level functions (operate on a Baselode3DScene instance)
// ---------------------------------------------------------------------------

/**
 * Compute positions for structural measurements and add disc meshes to the scene.
 *
 * @param {object} sceneCtx - Baselode3DScene instance
 * @param {Array} structures - Structural measurement rows
 * @param {Array} holes - Desurveyed hole objects with `points`
 * @param {object} [opts]
 * @param {number} [opts.maxDiscs=3000] - Cap on rendered discs for performance
 */
export function setStructuralDiscs(sceneCtx, structures, holes, opts = {}) {
  sceneCtx?.requestRender?.();
  if (!sceneCtx.scene) return;
  clearStructuralDiscs(sceneCtx);
  if (!structures?.length || !holes?.length) return;

  const { maxDiscs = 3000 } = opts;
  let input = structures;
  if (input.length > maxDiscs) {
    const step = input.length / maxDiscs;
    const sampled = [];
    for (let i = 0; i < maxDiscs; i++) {
      sampled.push(input[Math.floor(i * step)]);
    }
    input = sampled;
  }

  const traceRows = holes.flatMap(h => (h.points || []).map(p => ({ ...p, hole_id: h.id })));
  const enriched = computeStructuralPositions(input, traceRows, opts);
  if (!enriched.length) return;

  sceneCtx.structuralGroup = buildStructuralDiscs(enriched, opts);
  sceneCtx.scene.add(sceneCtx.structuralGroup);
  sceneCtx.structuralGroup.traverse(child => {
    if (child.isMesh) sceneCtx.structuralMeshes.push(child);
  });
  syncSelectables(sceneCtx);
}

/**
 * Per-frame update: draw the structural discs back to front for the
 * current camera.
 * @param {object} sceneCtx - Baselode3DScene instance
 */
export function updateStructuralDiscsFrame(sceneCtx) {
  if (!sceneCtx?.structuralGroup?.visible || !sceneCtx.camera) return;
  const primary = sceneCtx.structuralGroup.children.find((c) => c.userData?.isStructuralDiscs && !c.userData.primary);
  if (!primary) return;
  sortStructuralDiscs(primary, sceneCtx.camera, { scene: sceneCtx.scene });
  // Runs added for other transparent layers are picked like the first.
  const segments = primary.userData.segments || [primary];
  if (segments.length !== sceneCtx.structuralMeshes.length) {
    sceneCtx.structuralMeshes = segments.slice();
    syncSelectables(sceneCtx);
  }
}

/**
 * Remove all structural disc meshes from the scene and dispose GPU resources.
 *
 * @param {object} sceneCtx - Baselode3DScene instance
 */
export function clearStructuralDiscs(sceneCtx) {
  sceneCtx?.requestRender?.();
  if (sceneCtx._structuralHighlightMesh) {
    if (sceneCtx._selectedObject === sceneCtx._structuralHighlightMesh) applySelection(sceneCtx, null);
    sceneCtx._structuralHighlightMesh.removeFromParent();
    sceneCtx._structuralHighlightMesh.material.dispose();
    sceneCtx._structuralHighlightMesh = null;
  }
  if (sceneCtx.structuralGroup) {
    sceneCtx.scene.remove(sceneCtx.structuralGroup);
    sceneCtx.structuralGroup.traverse(child => {
      if (child.isMesh) {
        child.geometry.dispose();
        child.material.dispose();
        // Instanced meshes also own their instance buffers.
        if (child.isInstancedMesh) child.dispose();
      }
    });
    sceneCtx.structuralGroup = null;
  }
  sceneCtx.structuralMeshes = [];
  syncSelectables(sceneCtx);
}

/**
 * Show or hide the structural discs group.
 *
 * @param {object} sceneCtx - Baselode3DScene instance
 * @param {boolean} visible
 */
export function setStructuralDiscsVisible(sceneCtx, visible) {
  sceneCtx?.requestRender?.();
  if (sceneCtx.structuralGroup) {
    sceneCtx.structuralGroup.visible = Boolean(visible);
  }
}
