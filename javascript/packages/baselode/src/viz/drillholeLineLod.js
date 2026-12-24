/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import * as THREE from 'three';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { holeBaseColor, intervalRunsForHole, sampleLayerColorBytes } from './drillholeColorTexture.js';

/**
 * Screen-constant-width polyline representation of the drillhole set, used
 * as the far level of detail.  Colour runs are taken from the same interval
 * texture data as the tube shader, so both representations agree exactly.
 */

/**
 * Interpolate a point on a hole's polyline at a normalised measured depth.
 * @param {object} hole - hole metadata from buildDrillholeTubeGeometry
 * @param {number} t - normalised depth in [0, 1]
 * @param {THREE.Vector3} [out]
 * @returns {THREE.Vector3}
 */
export function pointAtNormalisedDepth(hole, t, out = new THREE.Vector3()) {
  const md = hole.mdMin + Math.min(1, Math.max(0, t)) * hole.length;
  const { points, mds } = hole;
  if (md <= mds[0]) return out.copy(points[0]);
  for (let i = 0; i < mds.length - 1; i += 1) {
    if (md <= mds[i + 1]) {
      const span = mds[i + 1] - mds[i];
      const f = span > 0 ? (md - mds[i]) / span : 0;
      return out.copy(points[i]).lerp(points[i + 1], f);
    }
  }
  return out.copy(points[points.length - 1]);
}

/**
 * Build the line representation for a colour layer.
 * @param {Array<object>} holesMeta
 * @param {object|null} layer - colour layer (null → per-hole base colours)
 * @param {object} [opts]
 * @param {number} [opts.lineWidth=2.5] - pixels
 * @param {THREE.Vector2} [opts.resolution]
 * @param {THREE.Vector3} [opts.origin] - coordinates are stored relative to this point
 * @param {Float32Array} [opts.holeFlags] - RGBA per hole; alpha 0 means ghosted
 * @param {THREE.Color} [opts.ghostColor] - background tint for ghosted holes
 * @param {number} [opts.ghostMix=0.12]
 * @returns {LineSegments2}
 */
export function buildDrillholeLines(holesMeta, layer, opts = {}) {
  // One segment per survey span plus at most one extra per colour
  // transition. Coincident boundaries need just one split. Allocate GPU
  // buffers directly instead of growing two large arrays of JS numbers.
  let capacity = 0;
  const data = layer?.intervalData;
  for (const hole of holesMeta) {
    capacity += hole.mds.length - 1;
    if (!data) continue;
    const start = hole.index * layer.width;
    const end = start + layer.width;
    for (let i = start + 1; i < end; i += 1) {
      if (data[i] !== data[i - 1]) capacity += 1;
    }
  }
  const positions = new Float32Array(capacity * 6);
  const colors = new Float32Array(capacity * 6);
  const segmentToHole = new Uint32Array(capacity);
  let count = 0;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const tmpColor = new THREE.Color();
  const origin = opts.origin || new THREE.Vector3();
  const ghost = opts.ghostColor || new THREE.Color(0xffffff);
  const ghostMix = opts.ghostMix ?? 0.12;

  function append(end, index) {
    if (a.distanceToSquared(end) >= 1e-12) {
      const offset = count * 6;
      positions[offset] = a.x - origin.x;
      positions[offset + 1] = a.y - origin.y;
      positions[offset + 2] = a.z - origin.z;
      positions[offset + 3] = end.x - origin.x;
      positions[offset + 4] = end.y - origin.y;
      positions[offset + 5] = end.z - origin.z;
      tmpColor.toArray(colors, offset);
      tmpColor.toArray(colors, offset + 3);
      segmentToHole[count++] = index;
    }
    a.copy(end);
  }

  holesMeta.forEach((hole) => {
    const runs = intervalRunsForHole(layer, hole.index);
    const base = holeBaseColor(hole.index);
    const ghosted = opts.holeFlags ? opts.holeFlags[hole.index * 4 + 3] < 0.5 : false;
    // Runs and stations are both ordered by measured depth. Walk them
    // together, retaining every bend without rescanning from the collar.
    const { points, mds } = hole;
    a.copy(points[0]);
    let station = 1;
    for (const run of runs) {
      const [r, g, bb] = sampleLayerColorBytes(layer, hole.index, (run.start + run.end) / 2, base);
      tmpColor.setRGB(r / 255, g / 255, bb / 255, THREE.SRGBColorSpace);
      if (ghosted) tmpColor.lerpColors(ghost, tmpColor, ghostMix);
      const mdEnd = hole.mdMin + run.end * hole.length;
      while (station < mds.length - 1 && mds[station] < mdEnd) {
        append(points[station++], hole.index);
      }
      const fraction = (mdEnd - mds[station - 1]) / (mds[station] - mds[station - 1]);
      b.lerpVectors(points[station - 1], points[station], Math.min(1, fraction));
      append(b, hole.index);
    }
  });

  const geometry = new LineSegmentsGeometry();
  if (count) {
    geometry.setPositions(positions.subarray(0, count * 6));
    geometry.setColors(colors.subarray(0, count * 6));
  }
  const material = new LineMaterial({
    color: 0xffffff,
    vertexColors: true,
    linewidth: opts.lineWidth ?? 2.5,
    worldUnits: false,
    fog: true,
    toneMapped: false,
  });
  if (opts.resolution) material.resolution.copy(opts.resolution);
  const lines = new LineSegments2(geometry, material);
  lines.name = 'baselode-drillhole-lines';
  lines.userData.segmentToHole = segmentToHole.subarray(0, count);
  return lines;
}

/**
 * Dispose a line object produced by buildDrillholeLines.
 */
export function disposeDrillholeLines(lines) {
  if (!lines) return;
  lines.geometry?.dispose?.();
  lines.material?.dispose?.();
}
