/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Keep a Lambert or Phong material lit by the scene's lights only.
 *
 * Newer three.js releases (0.183 included) also light MeshLambertMaterial
 * and MeshPhongMaterial with `scene.environment`, which Baselode3DScene sets
 * for its standard materials. On top of the scene lights that washes out
 * block and terrain colours. The strength comes from the scene-wide
 * `scene.environmentIntensity`, so there is no per-material setting: this
 * compiles the material without the image-based lighting step instead
 * (`lights_fragment_maps`, which otherwise only adds light maps, unused
 * here). Older releases, which never lit these materials from the
 * environment, render exactly as before.
 *
 * @param {THREE.Material} material
 * @returns {THREE.Material} The same material
 */
export function ignoreSceneEnvironment(material) {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_maps>', '');
  };
  material.customProgramCacheKey = () => 'baselode-ignore-scene-environment';
  return material;
}
