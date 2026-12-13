/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import * as THREE from 'three';
import { holeBaseColor } from './drillholeColorTexture.js';
import { applySpritePixelSize, createTextTexture, disposeSprite, measureTextLabelAspect, spriteScaleForPixels } from './sceneSprites.js';

/**
 * Collar markers, hole-id labels and collar drop lines for the drillhole
 * layer.  All three are cheap: two instanced meshes, one sprite per hole and
 * one line segment per hole.  A label's text is drawn into a texture only
 * when it is first shown, and at most MAX_HOLE_LABEL_TEXTURES are kept, so
 * a large project does not hold one GPU texture per hole.
 */

/** The most hole labels shown, and label textures kept, at one time. */
export const MAX_HOLE_LABEL_TEXTURES = 1024;

// An upper bound on a label's width-to-height ratio before it is measured,
// from its length: no glyph of the label font is wider than 1.5 em.
function widestLabelAspect(text, style) {
  const fontSize = style.fontSize ?? 12;
  const padding = style.padding ?? 5;
  return (String(text ?? '').length * 1.5 * fontSize + 2 * padding + 1) / (fontSize + 2 * padding);
}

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

// Per label group, runtime state that must not be cloned or serialised
// with userData: the sprites holding a texture (least recently shown
// first) and per-frame scratch arrays.
const labelGroupState = new WeakMap();
function labelState(group) {
  let state = labelGroupState.get(group);
  if (!state) {
    state = { textures: new Set(), distance: new Float64Array(0), opacity: new Float64Array(0) };
    labelGroupState.set(group, state);
    // A group seen for the first time owns no texture yet: a clone of a
    // drawn group shares the original's materials, so it lets go of them
    // (without disposing) and draws its own.
    for (const sprite of group.children) {
      if (sprite.userData.isLabel && sprite.material !== UNDRAWN_LABEL_MATERIAL) {
        sprite.material = UNDRAWN_LABEL_MATERIAL;
        sprite.visible = false;
      }
    }
  }
  return state;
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
 * distance so a dense project does not become a wall of text. Of the labels
 * in view, at most `maxLabels` - the nearest to the camera - are shown; a
 * label's text is drawn the first time it is shown.
 * @param {THREE.Group} labelGroup
 * @param {THREE.Camera} camera
 * @param {number} viewportHeight
 * @param {object} [opts]
 * @param {number} [opts.pixelHeight=18]
 * @param {number} [opts.fadeStart] - distance where fading starts
 * @param {number} [opts.fadeEnd] - distance where labels vanish
 * @param {number} [opts.maxLabels=MAX_HOLE_LABEL_TEXTURES] - labels shown,
 *   and label textures kept, at most
 * @param {THREE.Plane[]} [opts.clippingPlanes] - the renderer's world-space
 *   clipping planes (sections, slices): labels whose anchor they cut away
 *   are not shown
 * @param {boolean} [opts.clipIntersection=false] - the renderer's setting
 * @param {THREE.Vector3} [opts.origin] - ignored: distances use the
 *   group's world transform (kept for compatibility)
 */
export function updateLabelSprites(labelGroup, camera, viewportHeight, opts = {}) {
  if (!labelGroup || !camera) return;
  // three.js draws nothing under a hidden ancestor: draw no labels for it.
  for (let node = labelGroup; node; node = node.parent) if (!node.visible) return;
  const px = opts.pixelHeight ?? 18;
  const fadeStart = opts.fadeStart ?? Infinity;
  const fadeEnd = opts.fadeEnd ?? Infinity;
  const limit = Math.max(0, Math.floor(opts.maxLabels ?? MAX_HOLE_LABEL_TEXTURES));
  const fades = !camera.isOrthographicCamera && Number.isFinite(fadeStart);
  // Label positions to clip space, to leave labels out of view out of the
  // limit: a label counts while any part of it (its pixel size around the
  // anchor) is on screen.
  // With their parents, as the renderer will before drawing.
  camera.updateWorldMatrix(true, false);
  labelGroup.updateWorldMatrix(true, false);
  const toClip = new THREE.Matrix4()
    .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    .multiply(labelGroup.matrixWorld);
  const m = toClip.elements;
  const labelStyle = labelGroup.userData.labelStyle || {};
  const aspectOf = (sprite) => {
    if (sprite.userData.aspect === undefined) {
      sprite.userData.aspect = measureTextLabelAspect(sprite.userData.labelText, labelStyle) ?? undefined;
    }
    return sprite.userData.aspect ?? 1;
  };
  // three.js draws a sprite only if a sphere of 0.7071 times its largest
  // world scale (its pixel size, and 1 on z) meets the view frustum; a
  // label counts only if the renderer would draw it.
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  );
  const pixelScale = spriteScaleForPixels(camera, viewportHeight, px);
  // A label's half size on screen in normalised device units: a screen-sized
  // sprite's scale times the projection's (zoomed) x and y factors.
  // three.js applies the group's world scale to its sprites, per axis.
  const groupScale = new THREE.Vector3().setFromMatrixScale(labelGroup.matrixWorld);
  const halfHeight = 0.5 * pixelScale * groupScale.y * Math.abs(camera.projectionMatrix.elements[5]);
  const halfWidthPerAspect = 0.5 * pixelScale * groupScale.x * Math.abs(camera.projectionMatrix.elements[0]);
  const camPos = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
  const world = new THREE.Vector3();
  const sphereMeets = (radius) => frustum.planes.every((plane) => plane.distanceToPoint(world) >= -radius);
  // For a width-to-height ratio (an exact one, or an upper bound to reject
  // a label before measuring it).
  // Measured only if the smallest sphere misses; a sprite with
  // frustumCulled off is always drawn.
  const drawnByRenderer = (sprite, aspect) => {
    if (!sprite.frustumCulled) return true;
    const least = Math.SQRT1_2 * Math.max(pixelScale * groupScale.y, groupScale.z);
    if (sphereMeets(least)) return true;
    if (typeof aspect === 'function') aspect = aspect();
    const radius = Math.SQRT1_2 * Math.max(pixelScale * aspect * groupScale.x, pixelScale * groupScale.y, groupScale.z);
    return radius > least && sphereMeets(radius);
  };
  // Section and slice planes (world space): three.js discards the
  // fragments they cut. A label is kept if any of its on-screen part
  // survives them.
  const planes = opts.clippingPlanes || [];
  const intersection = Boolean(opts.clipIntersection);
  // Half the label's world diagonal for a width-to-height ratio:
  // screen-sized sprites scale with view depth (w) in perspective.
  const halfWorldDiagonal = (w, aspect) => 0.5 * pixelScale * (camera.isOrthographicCamera ? 1 : w)
    * Math.hypot(groupScale.y, aspect * groupScale.x);
  // Cheap rejection before any text is measured: the anchor is further
  // behind a plane than any label could reach.
  const surelyCutAway = (reach) => (intersection
    ? planes.every((plane) => plane.distanceToPoint(world) < -reach)
    : planes.some((plane) => plane.distanceToPoint(world) < -reach));
  // ...and acceptance without clipping: the whole label is on the kept side.
  const surelyKept = (reach) => (intersection
    ? planes.some((plane) => plane.distanceToPoint(world) > reach)
    : planes.every((plane) => plane.distanceToPoint(world) > reach));
  // A label faces the camera, so a point on it is its anchor plus offsets
  // along the camera's right and up axes, and its distance to a plane is
  // the anchor's distance plus a linear term in those offsets. Clipping in
  // offset space keeps the anchor's large world coordinates out of the
  // sums, so no tolerance depends on where the project is.
  const camRight = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
  const camUp = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1).normalize();
  const planeSlopes = planes.map((plane) => [plane.normal.dot(camRight), plane.normal.dot(camUp)]);
  const P = camera.projectionMatrix.elements;
  const onScreenPartSurvives = (x, y, w, halfWidth) => {
    const x0 = Math.max(-1, x - halfWidth);
    const x1 = Math.min(1, x + halfWidth);
    const y0 = Math.max(-1, y - halfHeight);
    const y1 = Math.min(1, y + halfHeight);
    if (x0 >= x1 || y0 >= y1) return false;
    // The on-screen part as offsets from the anchor (w is 1 for orthographic).
    const u0 = ((x0 - x) * w) / P[0];
    const u1 = ((x1 - x) * w) / P[0];
    const v0 = ((y0 - y) * w) / P[5];
    const v1 = ((y1 - y) * w) / P[5];
    const rect = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    const rectArea = Math.abs((u1 - u0) * (v1 - v0));
    const size = Math.max(Math.abs(u1 - u0), Math.abs(v1 - v0));
    // Kept by one plane: a face parallel to the plane is kept if it lies on
    // it (within rounding, relative to the label's size); otherwise some
    // area must remain, so a label that only touches the plane is cut.
    const clipBy = (polygon, k) => {
      const [a, b] = planeSlopes[k];
      const d = planes[k].distanceToPoint(world);
      if (Math.abs(a) + Math.abs(b) <= 1e-9) return d >= -1e-6 * size ? polygon : [];
      return clipPolygon(polygon, (point) => d + a * point[0] + b * point[1]);
    };
    const hasArea = (polygon) => polygonArea(polygon) > 1e-9 * rectArea;
    if (intersection) {
      // Cut only where every plane cuts: kept where any one plane keeps.
      return planes.some((_, k) => hasArea(clipBy(rect, k)));
    }
    let polygon = rect;
    for (let k = 0; k < planes.length && polygon.length; k += 1) polygon = clipBy(polygon, k);
    return hasArea(polygon);
  };
  const sprites = labelGroup.children;
  const n = sprites.length;
  const state = labelState(labelGroup);
  if (state.distance.length < n) {
    state.distance = new Float64Array(n);
    state.opacity = new Float64Array(n);
  }
  const { distance, opacity } = state;
  let candidates = 0;
  for (let i = 0; i < n; i += 1) {
    const p = sprites[i].position;
    world.copy(p).applyMatrix4(labelGroup.matrixWorld);
    const d = camPos.distanceTo(world);
    const w = m[3] * p.x + m[7] * p.y + m[11] * p.z + m[15];
    const x = (m[0] * p.x + m[4] * p.y + m[8] * p.z + m[12]) / w;
    const y = (m[1] * p.x + m[5] * p.y + m[9] * p.z + m[13]) / w;
    const z = (m[2] * p.x + m[6] * p.y + m[10] * p.z + m[14]) / w;
    const faded = !fades ? 1 : d <= fadeStart ? 1 : d >= fadeEnd ? 0 : 1 - (d - fadeStart) / (fadeEnd - fadeStart);
    // In view: part of the label's box is on screen, the renderer would
    // draw it, and sections leave some of that part. Text is measured only
    // for labels that pass every test that needs no width: faded-out labels,
    // labels far off screen and labels far behind a section never are.
    // A label must cover some of the screen, not just touch its edge.
    const sprite = sprites[i];
    const widest = sprite.userData.aspect ?? widestLabelAspect(sprite.userData.labelText, labelStyle);
    // Labels on camera layers the camera does not render never count.
    let inView = faded > 0.02 && w > 0 && z >= -1 && z <= 1 && Math.abs(y) < 1 + halfHeight
      && Math.abs(x) < 1 + halfWidthPerAspect * widest && sprite.layers.test(camera.layers)
      && drawnByRenderer(sprite, widest);
    let crossesPlane = false;
    if (inView && planes.length) {
      const reach = halfWorldDiagonal(w, widest);
      inView = !surelyCutAway(reach);
      crossesPlane = inView && !surelyKept(reach);
    }
    if (inView && Math.abs(x) >= 1) inView = Math.abs(x) < 1 + halfWidthPerAspect * aspectOf(sprite);
    if (inView) inView = drawnByRenderer(sprite, () => aspectOf(sprite));
    if (inView && crossesPlane) inView = onScreenPartSurvives(x, y, w, halfWidthPerAspect * aspectOf(sprite));
    const o = inView ? faded : 0;
    distance[i] = d;
    opacity[i] = o;
    if (o > 0.02) candidates += 1;
  }
  // More labels in view than the limit: show the nearest ones. Every label
  // nearer than the cutoff is shown; labels at exactly the cutoff fill the
  // slots left.
  let cutoff = Infinity;
  let tieSlots = limit;
  if (candidates > limit) {
    const near = new Float64Array(candidates);
    for (let i = 0, k = 0; i < n; i += 1) if (opacity[i] > 0.02) near[k++] = distance[i];
    near.sort();
    cutoff = limit > 0 ? near[limit - 1] : -Infinity;
    let below = 0;
    while (below < limit && near[below] < cutoff) below += 1;
    tieSlots = limit - below;
  }
  // Choose the labels first, then release textures no longer needed, then
  // draw the new ones, so no more than the limit are ever held.
  const chosen = new Set();
  let undrawn = 0;
  for (let i = 0; i < n; i += 1) {
    let show = opacity[i] > 0.02 && distance[i] <= cutoff;
    if (show && distance[i] === cutoff && cutoff !== Infinity) {
      show = tieSlots > 0;
      if (show) tieSlots -= 1;
    }
    if (!show) continue;
    chosen.add(sprites[i]);
    if (sprites[i].material === UNDRAWN_LABEL_MATERIAL) undrawn += 1;
  }
  const drawn = state.textures;
  // Keep textures for labels just hidden, up to the limit, so orbiting back
  // does not redraw them; release the least recently shown beyond it.
  for (const sprite of drawn) {
    if (drawn.size + undrawn <= Math.max(limit, chosen.size)) break;
    if (chosen.has(sprite)) continue;
    drawn.delete(sprite);
    releaseLabel(sprite);
  }
  for (let i = 0; i < n; i += 1) {
    const sprite = sprites[i];
    const show = chosen.has(sprite) && drawLabel(labelGroup, sprite);
    sprite.visible = show;
    if (!show) continue;
    drawn.delete(sprite); // most recently shown last
    drawn.add(sprite);
    applySpritePixelSize(sprite, camera, viewportHeight, px);
    sprite.material.opacity = fades ? opacity[i] : 1;
  }
}

// The part of a convex 2D polygon where a linear distance is >= 0, as
// three.js keeps points on a clipping plane (Sutherland-Hodgman).
function clipPolygon(points, distance) {
  const out = [];
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const da = distance(a);
    const db = distance(b);
    if (da >= 0) out.push(a);
    if ((da >= 0) !== (db >= 0)) {
      const t = da / (da - db);
      out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
    }
  }
  return out;
}

function polygonArea(points) {
  let twice = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    twice += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(twice) / 2;
}

/**
 * Dispose a group produced by the builders above.
 */
export function disposeAnnotationGroup(obj) {
  if (!obj) return;
  labelGroupState.get(obj)?.textures.clear();
  obj.traverse((child) => {
    if (child.isSprite) { releaseLabel(child); return; }
    child.geometry?.dispose?.();
    if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose?.());
    else child.material?.dispose?.();
  });
}
