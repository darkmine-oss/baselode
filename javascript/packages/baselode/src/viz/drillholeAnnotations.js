/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import * as THREE from 'three';
import { holeBaseColor } from './drillholeColorTexture.js';
import { applySpritePixelSize, createTextTexture, disposeSprite } from './sceneSprites.js';

/**
 * Collar markers, hole-id labels and collar drop lines for the drillhole
 * layer.  All three are cheap: two instanced meshes, one sprite per hole and
 * one line segment per hole.  A label's text is drawn into a texture only
 * when it is first shown, and at most MAX_HOLE_LABEL_TEXTURES are kept, so
 * a large project does not hold one GPU texture per hole.
 */

/** The most hole labels shown, and label textures kept, at one time. */
export const MAX_HOLE_LABEL_TEXTURES = 1024;

// Shared by every label sprite that has no texture yet; such sprites are
// never visible, so this material is never drawn.
const UNDRAWN_LABEL_MATERIAL = new THREE.SpriteMaterial({ visible: false });

/**
 * Build collar markers as two instanced meshes (a filled disc in the hole's
 * base colour and a dark ring outline).
 * @param {Array<object>} holesMeta - from buildDrillholeTubeGeometry
 * @param {Array<object>} singlePointHoles - holes with one station only
 * @param {object} [opts]
 * @param {number} [opts.radius=3] - disc radius in scene units
 * @param {boolean} [opts.dark=false] - dark background palette
 * @param {THREE.Vector3} [opts.origin] - positions are stored relative to this point
 * @returns {THREE.Group}
 */
export function buildCollarMarkers(holesMeta, singlePointHoles = [], opts = {}) {
  const radius = Math.max(opts.radius ?? 3, 1e-3);
  const origin = opts.origin || new THREE.Vector3();
  const entries = [
    ...holesMeta.map((h) => ({ point: h.collar, index: h.index, id: h.id, project: h.project, mdMin: h.mdMin })),
    ...singlePointHoles.map((h, i) => ({ point: h.point, index: -1, colorIndex: holesMeta.length + i, id: h.id, project: h.project, mdMin: 0 })),
  ];
  const group = new THREE.Group();
  group.name = 'baselode-collar-markers';
  if (!entries.length) return group;

  const disc = new THREE.InstancedMesh(
    new THREE.CircleGeometry(1, 28),
    new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }),
    entries.length,
  );
  const ring = new THREE.InstancedMesh(
    new THREE.RingGeometry(0.82, 1, 28),
    new THREE.MeshBasicMaterial({ color: opts.dark ? 0xf5f5f7 : 0x1f2937, side: THREE.DoubleSide, toneMapped: false }),
    entries.length,
  );
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3(radius, radius, radius);
  const ringScale = new THREE.Vector3(radius * 1.25, radius * 1.25, radius * 1.25);
  const lift = new THREE.Vector3(0, 0, radius * 0.05);
  entries.forEach((e, i) => {
    const p = e.point.clone().sub(origin).add(lift);
    m.compose(p, q, s);
    disc.setMatrixAt(i, m);
    disc.setColorAt(i, holeBaseColor(e.colorIndex ?? e.index));
    m.compose(p, q, ringScale);
    ring.setMatrixAt(i, m);
  });
  disc.instanceMatrix.needsUpdate = true;
  if (disc.instanceColor) disc.instanceColor.needsUpdate = true;
  ring.instanceMatrix.needsUpdate = true;
  ring.renderOrder = 2;
  disc.renderOrder = 3;
  disc.userData.collarEntries = entries;
  disc.userData.isCollarDiscs = true;
  group.add(ring, disc);
  return group;
}

/**
 * Raycast the collar discs.  Returns the nearest collar hit with its entry
 * (works for single-station holes that have no tube).
 * @param {THREE.Group} markerGroup
 * @param {THREE.Raycaster} raycaster
 * @returns {{entry: object, point: THREE.Vector3, distance: number}|null}
 */
export function pickCollar(markerGroup, raycaster) {
  if (!markerGroup?.visible) return null;
  const disc = markerGroup.children.find((c) => c.userData?.isCollarDiscs);
  if (!disc) return null;
  const hits = [];
  disc.raycast(raycaster, hits);
  if (!hits.length) return null;
  hits.sort((x, y) => x.distance - y.distance);
  const hit = hits[0];
  const entry = disc.userData.collarEntries[hit.instanceId];
  return entry ? { entry, point: hit.point, distance: hit.distance } : null;
}

/**
 * Build one hole-id label sprite per hole, hovering above the collar.
 * @param {Array<object>} holesMeta
 * @param {Array<object>} singlePointHoles
 * @param {object} [opts]
 * @param {number} [opts.lift=6] - vertical offset above the collar
 * @param {boolean} [opts.dark=false]
 * @param {THREE.Vector3} [opts.origin] - positions are stored relative to this point
 * @returns {THREE.Group}
 */
export function buildHoleLabels(holesMeta, singlePointHoles = [], opts = {}) {
  const group = new THREE.Group();
  group.name = 'baselode-hole-labels';
  const lift = opts.lift ?? 6;
  const origin = opts.origin || new THREE.Vector3();
  const style = opts.dark
    ? { color: '#f5f5f7', background: 'rgba(20,20,28,0.78)', border: 'rgba(255,255,255,0.25)' }
    : { color: '#1f2937', background: 'rgba(255,255,255,0.86)', border: 'rgba(15,23,42,0.25)' };
  const entries = [
    ...holesMeta.map((h) => ({ point: h.collar, id: h.id })),
    ...singlePointHoles.map((h) => ({ point: h.point, id: h.id })),
  ];
  if (typeof document === 'undefined') return group; // no canvas to draw text
  group.userData.labelStyle = { fontSize: 11, ...style };
  group.userData.labelTextures = new Set(); // sprites holding a texture, least recently shown first
  entries.forEach((e) => {
    const sprite = new THREE.Sprite(UNDRAWN_LABEL_MATERIAL);
    sprite.visible = false;
    sprite.renderOrder = 1000;
    sprite.userData.isLabel = true;
    sprite.userData.labelText = e.id;
    sprite.position.copy(e.point).sub(origin).add(new THREE.Vector3(0, 0, lift));
    sprite.userData.anchor = e.point.clone();
    sprite.userData.holeId = e.id;
    group.add(sprite);
  });
  return group;
}

// Give a label sprite its own texture and material; false when the text
// cannot be drawn (no 2D canvas).
function drawLabel(group, sprite) {
  if (sprite.material !== UNDRAWN_LABEL_MATERIAL) return true;
  const label = createTextTexture(sprite.userData.labelText, group.userData.labelStyle);
  if (!label) return false;
  sprite.material = new THREE.SpriteMaterial({
    map: label.texture,
    sizeAttenuation: false,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  sprite.userData.aspect = label.aspect;
  sprite.userData.pixelHeight = label.pixelHeight;
  return true;
}

function releaseLabel(sprite) {
  if (sprite.material === UNDRAWN_LABEL_MATERIAL) return;
  disposeSprite(sprite);
  sprite.material = UNDRAWN_LABEL_MATERIAL;
  sprite.visible = false;
}

/**
 * Vertical drop lines from each collar down (or up) to a datum elevation.
 * Useful when the ground grid sits at a different elevation to the collars.
 * @param {Array<object>} holesMeta
 * @param {Array<object>} singlePointHoles
 * @param {number} datumZ
 * @param {object} [opts]
 * @param {boolean} [opts.dark=false]
 * @param {THREE.Vector3} [opts.origin] - positions are stored relative to this point
 * @returns {THREE.LineSegments|null}
 */
export function buildCollarDropLines(holesMeta, singlePointHoles, datumZ, opts = {}) {
  if (!Number.isFinite(datumZ)) return null;
  const pts = [];
  const origin = opts.origin || new THREE.Vector3();
  const push = (p) => {
    if (Math.abs(p.z - datumZ) < 1e-3) return;
    pts.push(p.x - origin.x, p.y - origin.y, p.z - origin.z, p.x - origin.x, p.y - origin.y, datumZ - origin.z);
  };
  holesMeta.forEach((h) => push(h.collar));
  singlePointHoles.forEach((h) => push(h.point));
  if (!pts.length) return null;
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const mat = new THREE.LineBasicMaterial({ color: opts.dark ? 0x9a9ab0 : 0x6b7280, transparent: true, opacity: 0.45, toneMapped: false });
  const lines = new THREE.LineSegments(geom, mat);
  lines.name = 'baselode-collar-drop-lines';
  return lines;
}

/**
 * Per-frame update: keep labels a constant pixel size and fade them out with
 * distance so a dense project does not become a wall of text.
 * @param {THREE.Group} labelGroup
 * @param {THREE.Camera} camera
 * @param {number} viewportHeight
 * @param {object} [opts]
 * @param {number} [opts.pixelHeight=18]
 * @param {number} [opts.fadeStart] - distance where fading starts
 * @param {number} [opts.fadeEnd] - distance where labels vanish
 * @param {THREE.Vector3} [opts.origin] - the group's world offset (sprite positions are local)
 */
export function updateLabelSprites(labelGroup, camera, viewportHeight, opts = {}) {
  if (!labelGroup || !labelGroup.visible || !camera) return;
  const px = opts.pixelHeight ?? 18;
  const fadeStart = opts.fadeStart ?? Infinity;
  const fadeEnd = opts.fadeEnd ?? Infinity;
  const limit = Math.max(0, Math.floor(opts.maxLabels ?? MAX_HOLE_LABEL_TEXTURES));
  const camPos = opts.origin ? camera.position.clone().sub(opts.origin) : camera.position;
  const fades = !camera.isOrthographicCamera && Number.isFinite(fadeStart);
  const sprites = labelGroup.children;
  const n = sprites.length;
  let scratch = labelGroup.userData.labelScratch;
  if (!scratch || scratch.distance.length < n) {
    scratch = { distance: new Float64Array(n), opacity: new Float32Array(n) };
    labelGroup.userData.labelScratch = scratch;
  }
  const { distance, opacity } = scratch;
  let candidates = 0;
  for (let i = 0; i < n; i += 1) {
    const d = camPos.distanceTo(sprites[i].position);
    const o = !fades ? 1 : d <= fadeStart ? 1 : d >= fadeEnd ? 0 : 1 - (d - fadeStart) / (fadeEnd - fadeStart);
    distance[i] = d;
    opacity[i] = o;
    if (o > 0.02) candidates += 1;
  }
  // More labels in view than the limit: show the nearest ones.
  let cutoff = Infinity;
  if (candidates > limit) {
    const near = new Float64Array(candidates);
    for (let i = 0, k = 0; i < n; i += 1) if (opacity[i] > 0.02) near[k++] = distance[i];
    near.sort();
    cutoff = limit > 0 ? near[limit - 1] : -Infinity;
  }
  const drawn = labelGroup.userData.labelTextures || new Set();
  labelGroup.userData.labelTextures = drawn;
  let shown = 0;
  for (let i = 0; i < n; i += 1) {
    const sprite = sprites[i];
    const show = opacity[i] > 0.02 && distance[i] <= cutoff && shown < limit && drawLabel(labelGroup, sprite);
    sprite.visible = show;
    if (!show) continue;
    shown += 1;
    drawn.delete(sprite); // most recently shown last
    drawn.add(sprite);
    applySpritePixelSize(sprite, camera, viewportHeight, px);
    sprite.material.opacity = fades ? opacity[i] : 1;
  }
  // Keep textures for labels just hidden, up to the limit, so orbiting back
  // does not redraw them; release the least recently shown beyond it.
  for (const sprite of drawn) {
    if (drawn.size <= Math.max(limit, shown)) break;
    if (sprite.visible) continue;
    drawn.delete(sprite);
    releaseLabel(sprite);
  }
}

/**
 * Dispose a group produced by the builders above.
 */
export function disposeAnnotationGroup(obj) {
  if (!obj) return;
  obj.userData?.labelTextures?.clear?.();
  obj.traverse((child) => {
    if (child.isSprite) { releaseLabel(child); return; }
    child.geometry?.dispose?.();
    if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose?.());
    else child.material?.dispose?.();
  });
}
