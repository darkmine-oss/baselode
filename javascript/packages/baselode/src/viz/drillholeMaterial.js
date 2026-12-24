/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import * as THREE from 'three';
import { NO_DATA_COLOR } from './drillholeColorTexture.js';

/**
 * Uniforms shared between the tube material and the scene.  Create once per
 * drillhole layer and mutate `.value` fields at runtime.
 */
export function createDrillholeUniforms() {
  return {
    // Interval values. Rectangular (one row of depth texels per hole) by
    // default; packed rows located through uIntervalLayout (per hole: start
    // column, start row, texel count) when uIntervalPacked is 1, as
    // packIntervalLayer builds them.
    uIntervalTex: { value: null },
    uIntervalTexPrev: { value: null },
    uIntervalPacked: { value: 0 },
    uIntervalPackedPrev: { value: 0 },
    uIntervalTexSize: { value: new THREE.Vector2(1, 1) },
    uIntervalTexSizePrev: { value: new THREE.Vector2(1, 1) },
    uIntervalLayout: { value: null },
    uIntervalLayoutPrev: { value: null },
    uRampTex: { value: null },
    uRampTexPrev: { value: null },
    // Per-hole data: hole i at texel (i % width, floor(i / width)) when
    // uHoleTexSize is set (as is the layout texture), else one row of
    // uHoleCount texels.
    uHoleTex: { value: null },
    uHoleTexSize: { value: new THREE.Vector2(0, 0) },
    uHoleCount: { value: 1 },
    uMode: { value: 0 },          // 0 = per-hole base colour, 1 = interval lookup
    uModePrev: { value: 0 },
    uMix: { value: 1 },           // crossfade 0 → 1 from previous to current layer
    uRadius: { value: 1 },
    uScreenRadius: { value: 0 },  // pixels; 0 disables constant-pixel mode
    uDepthScale: { value: 0 },
    uOrtho: { value: 0 },
    uSelected: { value: -1 },
    uNoDataColor: { value: new THREE.Color(NO_DATA_COLOR) },
    uGhostColor: { value: new THREE.Color(0xffffff) },
    uGhostMix: { value: 0.12 },
    uSelectedBoost: { value: 1.35 },
  };
}

/**
 * Create the merged-tube material.  A standard PBR material with a small
 * shader injection: the vertex stage rebuilds the tube surface from the
 * centreline + radial attributes (so radius is a uniform), and the fragment
 * stage looks the colour up from the interval texture by measured depth.
 *
 * @param {object} uniforms - from createDrillholeUniforms()
 * @param {object} [opts]
 * @param {number} [opts.roughness=0.42]
 * @param {number} [opts.metalness=0.08]
 * @param {number} [opts.envMapIntensity=0.7]
 * @param {THREE.Texture|null} [opts.envMap] - the scene's environment map.
 *   Pass it so `envMapIntensity` applies: since three.js r163 a material
 *   without its own envMap takes `scene.environment` at the scene-wide
 *   `environmentIntensity` instead.
 * @returns {THREE.MeshStandardMaterial}
 */
export function createDrillholeTubeMaterial(uniforms, opts = {}) {
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: opts.roughness ?? 0.42,
    metalness: opts.metalness ?? 0.08,
    side: THREE.FrontSide,
    // Hole colours are data: ACES tone mapping would lift and desaturate
    // them, so the tubes read paler than the unlit line LOD.
    toneMapped: false,
  });
  material.envMap = opts.envMap || null;
  material.envMapIntensity = opts.envMapIntensity ?? 0.7;
  material.userData.uniforms = uniforms;
  material.customProgramCacheKey = () => 'baselode-drillhole-tube-v4';

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aCentre;
        attribute vec3 aRadial;
        attribute float aHole;
        attribute float aMdNorm;
        uniform float uRadius;
        uniform float uScreenRadius;
        uniform float uDepthScale;
        uniform float uOrtho;
        uniform float uSelected;
        uniform float uSelectedBoost;
        varying float vHole;
        varying float vMdNorm;`)
      .replace('#include <begin_vertex>', `
        vHole = aHole;
        vMdNorm = aMdNorm;
        float baselodeRadius = uRadius;
        if (uScreenRadius > 0.0) {
          vec4 centreView = modelViewMatrix * vec4(aCentre, 1.0);
          float depth = max(-centreView.z, 1e-4);
          baselodeRadius = uScreenRadius * (uOrtho > 0.5 ? uDepthScale : depth * uDepthScale);
        }
        if (uSelected >= 0.0 && abs(aHole - uSelected) < 0.5) baselodeRadius *= uSelectedBoost;
        vec3 transformed = aCentre + aRadial * baselodeRadius;`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        // Texel addresses and ramp positions need high precision where the
        // GPU has it, whatever float precision the renderer chose: three.js
        // before r161 sets no sampler precision, and a 16-bit float cannot
        // hold an address like 2049. (Without any high precision, the scene
        // uses the rectangular textures instead of packed ones.)
        #ifdef GL_FRAGMENT_PRECISION_HIGH
          #define BASELODE_DATA highp
        #else
          #define BASELODE_DATA mediump
        #endif
        uniform BASELODE_DATA sampler2D uIntervalTex;
        uniform BASELODE_DATA sampler2D uIntervalTexPrev;
        uniform float uIntervalPacked;
        uniform float uIntervalPackedPrev;
        uniform BASELODE_DATA vec2 uIntervalTexSize;
        uniform BASELODE_DATA vec2 uIntervalTexSizePrev;
        uniform BASELODE_DATA sampler2D uIntervalLayout;
        uniform BASELODE_DATA sampler2D uIntervalLayoutPrev;
        uniform sampler2D uRampTex;
        uniform sampler2D uRampTexPrev;
        uniform BASELODE_DATA sampler2D uHoleTex;
        uniform BASELODE_DATA vec2 uHoleTexSize;
        uniform BASELODE_DATA float uHoleCount;
        uniform float uMode;
        uniform float uModePrev;
        uniform float uMix;
        uniform vec3 uNoDataColor;
        uniform vec3 uGhostColor;
        uniform float uGhostMix;
        varying BASELODE_DATA float vHole;
        varying BASELODE_DATA float vMdNorm;

        // floor(a / b) for whole numbers below 2^23, exactly: the half keeps
        // floor() off exact multiples, and the remainder corrects a GPU whose
        // division (a reciprocal multiplication) lands one out.
        BASELODE_DATA float baselodeWholeDiv(BASELODE_DATA float a, BASELODE_DATA float b) {
          BASELODE_DATA float q = floor((a + 0.5) / b);
          BASELODE_DATA float r = a - q * b;
          if (r < 0.0) q -= 1.0;
          else if (r >= b) q += 1.0;
          return q;
        }

        // Centre of texel (column, row), wrapping column at the width.
        // GLSL ES 1.0 (no texelFetch), so WebGL 1 renderers still compile it.
        BASELODE_DATA vec2 baselodeTexelUv(BASELODE_DATA float column, BASELODE_DATA float row, BASELODE_DATA vec2 size) {
          BASELODE_DATA float wraps = baselodeWholeDiv(column, size.x);
          return (vec2(column - wraps * size.x, row + wraps) + 0.5) / size;
        }

        // Rectangular: one row of depth texels per hole. Packed: the hole's
        // row starts at (column, row) of the texture and wraps at its width
        // (see packIntervalLayer). The full row's texel is found first, as
        // the rectangular lookup rounds it, then divided by the hole's
        // stride.
        vec3 baselodeLayerColor(BASELODE_DATA sampler2D intervals, float isPacked, BASELODE_DATA vec2 size, BASELODE_DATA sampler2D holeRows, sampler2D ramp, float mode, vec3 base, BASELODE_DATA vec2 holeUv, BASELODE_DATA float legacyRow, BASELODE_DATA float md) {
          if (mode < 0.5) return base;
          BASELODE_DATA float t;
          if (isPacked > 0.5) {
            BASELODE_DATA vec4 row = texture2D(holeRows, holeUv);
            if (row.z < 0.5) return uNoDataColor;
            BASELODE_DATA float full = row.z * row.w;
            BASELODE_DATA float fullTexel = clamp(floor(md * full), 0.0, full - 1.0);
            BASELODE_DATA float column = row.x + min(baselodeWholeDiv(fullTexel, row.w), row.z - 1.0);
            t = texture2D(intervals, baselodeTexelUv(column, row.y, size)).r;
          } else {
            t = texture2D(intervals, vec2(md, legacyRow)).r;
          }
          if (t < 0.0) return uNoDataColor;
          return texture2D(ramp, vec2(t, 0.5)).rgb;
        }`)
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', `
        BASELODE_DATA float baselodeIndex = floor(vHole + 0.5);
        BASELODE_DATA float baselodeRow = (baselodeIndex + 0.5) / uHoleCount;
        BASELODE_DATA vec2 baselodeHoleUv = uHoleTexSize.x > 0.5
          ? baselodeTexelUv(baselodeIndex, 0.0, uHoleTexSize)
          : vec2(baselodeRow, 0.5);
        vec4 baselodeHole = texture2D(uHoleTex, baselodeHoleUv);
        BASELODE_DATA float baselodeMd = clamp(vMdNorm, 0.0, 1.0);
        vec3 baselodeColor = baselodeLayerColor(uIntervalTex, uIntervalPacked, uIntervalTexSize, uIntervalLayout, uRampTex, uMode, baselodeHole.rgb, baselodeHoleUv, baselodeRow, baselodeMd);
        if (uMix < 0.999) {
          vec3 prev = baselodeLayerColor(uIntervalTexPrev, uIntervalPackedPrev, uIntervalTexSizePrev, uIntervalLayoutPrev, uRampTexPrev, uModePrev, baselodeHole.rgb, baselodeHoleUv, baselodeRow, baselodeMd);
          baselodeColor = mix(prev, baselodeColor, uMix);
        }
        if (baselodeHole.a < 0.5) baselodeColor = mix(uGhostColor, baselodeColor, uGhostMix);
        // Selection changes radius in the vertex shader, never the data.
        vec4 diffuseColor = vec4( baselodeColor * diffuse, opacity );`)
      .replace('#include <tonemapping_fragment>', `
        // Retain the shape from the scene lighting without adding white
        // specular highlights or tinting the palette. Shade in linear space
        // before Three converts the result to the output colour space.
        const vec3 baselodeLuma = vec3(0.2126, 0.7152, 0.0722);
        float baselodeLight = dot(gl_FragColor.rgb, baselodeLuma)
          / max(dot(diffuseColor.rgb, baselodeLuma), 0.0001);
        gl_FragColor.rgb = diffuseColor.rgb * mix(0.76, 1.0, clamp(baselodeLight, 0.0, 1.0));
        #include <tonemapping_fragment>`);
  };

  return material;
}

/**
 * Update the uniforms that depend on the camera / viewport each frame so the
 * constant-pixel-width mode stays correct.
 * @param {object} uniforms
 * @param {THREE.Camera} camera
 * @param {number} viewportHeight - CSS pixels
 */
export function updateDrillholeCameraUniforms(uniforms, camera, viewportHeight) {
  if (!uniforms || !camera || !(viewportHeight > 0)) return;
  if (camera.isOrthographicCamera) {
    uniforms.uOrtho.value = 1;
    uniforms.uDepthScale.value = ((camera.top - camera.bottom) / (camera.zoom || 1)) / viewportHeight;
  } else {
    uniforms.uOrtho.value = 0;
    const fov = THREE.MathUtils.degToRad(camera.fov || 28);
    uniforms.uDepthScale.value = (2 * Math.tan(fov / 2)) / viewportHeight;
  }
}
