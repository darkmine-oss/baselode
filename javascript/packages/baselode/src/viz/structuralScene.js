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
  const mesh = new StructuralDiscsMesh(geom, mat, discs.length);
  const origin = discs[0].position;
  mesh.position.copy(origin);
  // Discs are spread across the project; the instances, not the shared
  // geometry, bound the mesh (older three.js culls by the geometry alone).
  mesh.frustumCulled = false;

  const n = discs.length;
  const matrix = new THREE.Matrix4();
  const local = new THREE.Vector3();
  const unit = new THREE.Vector3(1, 1, 1);
  const color = new THREE.Color();
  discs.forEach((d, i) => {
    local.subVectors(d.position, origin);
    matrix.compose(local, d.quaternion, unit);
    mesh.setMatrixAt(i, matrix);
    mesh.setColorAt(i, color.setHex(d.color));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere?.();

  mesh.userData = {
    type: 'structure',
    isStructuralDiscs: true,
    structures: discs.map((d) => d.data),
    // Draw slot -> measurement index (slots are reordered back to front).
    order: Array.from({ length: n }, (_, i) => i),
  };
  group.add(mesh);
  return group;
}

// The disc mesh's class, so clones keep its picking (three.js clones
// through the constructor). A mesh read back by ObjectLoader is a plain
// InstancedMesh: it gets the same picking when first sorted.
class StructuralDiscsMesh extends THREE.InstancedMesh {
  raycast(raycaster, intersects) {
    raycastDiscs.call(this, raycaster, intersects);
  }
}

// The selection outline's copy of one disc: drawn only for the outline
// pass, never picked (in clones too).
class StructuralOutlineMesh extends THREE.Mesh {
  raycast() {}
}

function raycastNothing() {}

// Instance-matrix version at each mesh's last sort.
const sortedVersion = new WeakMap();

// Give a cloned or deserialised disc mesh what three.js does not copy:
// the face-pass shader hook and the picking rules.
function adoptDiscMesh(mesh) {
  drawBackThenFront(mesh.material);
  if (!(mesh instanceof StructuralDiscsMesh)) mesh.raycast = raycastDiscs;
  for (const sibling of mesh.parent?.children || []) {
    if (sibling.userData?.isStructuralHighlight && !(sibling instanceof StructuralOutlineMesh)) sibling.raycast = raycastNothing;
  }
}

// Hits carry their measurement index, so a hit kept across frames still
// names its disc after the instances are re-sorted.
// Only the first geometry copy is raycast: the second draws the same
// triangles' other faces and would report every crossing twice.
function raycastDiscs(raycaster, intersects) {
  const from = intersects.length;
  const range = this.geometry.drawRange;
  const { start, count } = range;
  range.start = 0;
  range.count = this.geometry.index.count / 2;
  try {
    THREE.InstancedMesh.prototype.raycast.call(this, raycaster, intersects);
  } finally {
    range.start = start;
    range.count = count;
  }
  const order = this.userData.order;
  for (let k = from; k < intersects.length; k += 1) {
    const hit = intersects[k];
    if (hit.object === this && Number.isInteger(hit.instanceId)) hit.measurementIndex = order[hit.instanceId];
  }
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

const facePassMaterials = new WeakSet();
function drawBackThenFront(material) {
  if (facePassMaterials.has(material)) return;
  facePassMaterials.add(material);
  material.needsUpdate = true;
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
  if (!ud.isStructuralDiscs) return ud.type === 'structure' ? ud : null; // a separate disc mesh
  if (Number.isInteger(hit.measurementIndex)) return ud.structures[hit.measurementIndex] ?? null;
  if (!Number.isInteger(hit.instanceId)) return null;
  return ud.structures[ud.order[hit.instanceId]] ?? null;
}

/**
 * Reorder a structural disc mesh's instances back to front for `camera`, as
 * three.js orders separate transparent objects (by the depth of their
 * centre, farthest first, ties in creation order).
 *
 * The discs are one draw, so other transparent objects (rasters, volumes,
 * transparent blocks) sort against the disc set as a whole, by its
 * bounding sphere's centre, rather than between individual discs.
 *
 * @param {THREE.InstancedMesh} mesh - from {@link buildStructuralDiscs}
 * @param {THREE.Camera} camera
 * @returns {boolean} whether any instances were reordered
 */
export function sortStructuralDiscs(mesh, camera) {
  if (!mesh?.userData?.isStructuralDiscs || !camera) return false;
  adoptDiscMesh(mesh);
  // Instances edited since the last sort (setMatrixAt + needsUpdate) may
  // have moved: refresh the bounds raycasting checks first.
  if (sortedVersion.get(mesh) !== mesh.instanceMatrix.version) mesh.computeBoundingSphere();
  // Sorted from the instances as they stand, so edits made with
  // setMatrixAt / setColorAt are kept.
  // Only the instances drawn and picked (mesh.count); the rest keep their
  // slots.
  const current = mesh.userData.order;
  const n = Math.min(current.length, mesh.count);
  const instanceMatrices = mesh.instanceMatrix.array;
  mesh.updateWorldMatrix(true, false);
  camera.updateWorldMatrix(true, false);
  // Distance in front of the camera (view space), which orders discs as
  // three.js's clip-space depth does, for reversed depth buffers too.
  const toView = new THREE.Matrix4().multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld).elements;
  const depth = new Float64Array(n);
  for (let k = 0; k < n; k += 1) {
    const x = instanceMatrices[k * 16 + 12];
    const y = instanceMatrices[k * 16 + 13];
    const z = instanceMatrices[k * 16 + 14];
    depth[k] = -(toView[2] * x + toView[6] * y + toView[10] * z + toView[14]);
  }
  // Slots, farthest first; ties in measurement order.
  const slots = Array.from({ length: n }, (_, k) => k)
    .sort((a, b) => (depth[b] - depth[a]) || (current[a] - current[b]));
  if (slots.every((slot, k) => slot === k)) {
    sortedVersion.set(mesh, mesh.instanceMatrix.version);
    return false;
  }
  const matrices = instanceMatrices.slice(0, n * 16);
  const colors = mesh.instanceColor?.array.slice(0, n * 3);
  for (let k = 0; k < n; k += 1) {
    const slot = slots[k];
    instanceMatrices.set(matrices.subarray(slot * 16, slot * 16 + 16), k * 16);
    if (colors) mesh.instanceColor.array.set(colors.subarray(slot * 3, slot * 3 + 3), k * 3);
  }
  // A new userData object: three.js shares userData between a mesh and
  // its toJSON / ObjectLoader copies, which hold their own instances.
  mesh.userData = { ...mesh.userData, order: [...slots.map((slot) => current[slot]), ...current.slice(n)] };
  for (const attribute of [mesh.instanceMatrix, mesh.instanceColor]) {
    if (!attribute) continue;
    // The whole buffer changed: drop any pending partial upload ranges.
    attribute.clearUpdateRanges?.();
    if (attribute.updateRange) attribute.updateRange.count = -1; // three.js before r159
    attribute.needsUpdate = true;
  }
  sortedVersion.set(mesh, mesh.instanceMatrix.version); // a reorder keeps the bounds
  return true;
}

/**
 * An invisible copy of one structural disc, for the selection outline (the
 * outline pass would otherwise outline every instance). It sits beside the
 * disc mesh in its group, so it hides with the discs, follows the mesh's
 * transform each frame, and carries the disc's measurement in its
 * userData. (Not a child of the disc mesh: the outline pass hides every
 * unselected mesh, with its children, while it draws the selection.)
 * @param {object} sceneCtx - Baselode3DScene instance
 * @param {{object: THREE.InstancedMesh, instanceId: number, measurementIndex?: number}} hit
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
    proxy = new StructuralOutlineMesh(mesh.geometry, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    proxy.matrixAutoUpdate = false;
    sceneCtx._structuralHighlightMesh = proxy;
    group.add(proxy);
  }
  outlineSource.set(proxy, mesh);
  const index = Number.isInteger(hit.measurementIndex) ? hit.measurementIndex : mesh.userData.order[hit.instanceId];
  outlinedMeasurement.set(proxy, index);
  // The selected object carries the measurement, as a separate disc did.
  proxy.userData = { ...mesh.userData.structures[index], isStructuralHighlight: true };
  proxy.visible = true;
  placeOutline(proxy);
  return proxy;
}

const outlinedMeasurement = new WeakMap();
const outlineSource = new WeakMap();

// Put the outline on its disc: the disc mesh's local transform (the
// caller's own matrix when matrixAutoUpdate is off) times the disc's
// current instance matrix. Returns whether that disc is drawn.
function placeOutline(proxy) {
  const mesh = outlineSource.get(proxy);
  if (!mesh || mesh.parent !== proxy.parent) return false;
  const slot = mesh.userData.order.indexOf(outlinedMeasurement.get(proxy));
  if (slot < 0 || slot >= mesh.count) return false;
  if (mesh.matrixAutoUpdate) mesh.updateMatrix();
  const placed = new THREE.Matrix4().fromArray(mesh.instanceMatrix.array, slot * 16).premultiply(mesh.matrix);
  if (!placed.equals(proxy.matrix)) {
    proxy.matrix.copy(placed);
    proxy.matrixWorldNeedsUpdate = true;
  }
  return mesh.visible;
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
  const mesh = sceneCtx.structuralGroup.children.find((c) => c.isInstancedMesh && c.userData?.isStructuralDiscs);
  if (mesh) sortStructuralDiscs(mesh, sceneCtx.camera);
  // The outline copy draws only while it is the selection, and follows its
  // disc: the mesh's transform and edits to the instance.
  const proxy = sceneCtx._structuralHighlightMesh;
  if (proxy?.parent) {
    proxy.visible = sceneCtx._selectedObject === proxy && placeOutline(proxy);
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
