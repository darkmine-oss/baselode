/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * Dispose the GPU resources of an object and everything under it: each
 * geometry, each material (or material array), and the instance buffers of
 * instanced meshes. Textures referenced by materials are left alone, since
 * they are often shared; pass `sprite` to handle sprites (and their label
 * textures) yourself instead.
 *
 * @param {import('three').Object3D|null|undefined} root
 * @param {object} [options]
 * @param {(sprite: import('three').Sprite) => void} [options.sprite] - called for each sprite in place of the default disposal
 */
export function disposeObject3D(root, { sprite } = {}) {
  if (!root) return;
  root.traverse((child) => {
    if (sprite && child.isSprite) { sprite(child); return; }
    child.geometry?.dispose?.();
    const { material } = child;
    if (Array.isArray(material)) material.forEach((m) => m?.dispose?.());
    else material?.dispose?.();
    if (child.isInstancedMesh) child.dispose();
  });
}
