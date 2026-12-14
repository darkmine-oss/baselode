/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';

import { disposeObject3D } from '../src/viz/disposeObject3D.js';

function spyDispose(resource) {
  return vi.spyOn(resource, 'dispose');
}

describe('disposeObject3D', () => {
  it('disposes every geometry, material, material array and instance buffer under the root', () => {
    const root = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    const multi = new THREE.Mesh(new THREE.BoxGeometry(), [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()]);
    const instanced = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 3);
    const texture = new THREE.Texture();
    mesh.material.map = texture;
    root.add(mesh, multi);
    multi.add(instanced); // nested
    const spies = [
      spyDispose(mesh.geometry), spyDispose(mesh.material),
      spyDispose(multi.geometry), ...multi.material.map(spyDispose),
      spyDispose(instanced.geometry), spyDispose(instanced.material), spyDispose(instanced),
    ];
    const textureSpy = spyDispose(texture);
    disposeObject3D(root);
    for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
    expect(textureSpy).not.toHaveBeenCalled(); // textures may be shared
  });

  it('hands sprites to the callback instead', () => {
    const root = new THREE.Group();
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial());
    root.add(sprite);
    const materialSpy = spyDispose(sprite.material);
    const handled = [];
    disposeObject3D(root, { sprite: (s) => handled.push(s) });
    expect(handled).toEqual([sprite]);
    expect(materialSpy).not.toHaveBeenCalled();
    // Without a callback a sprite's material is disposed like any other.
    disposeObject3D(root);
    expect(materialSpy).toHaveBeenCalledTimes(1);
  });

  it('ignores a missing root', () => {
    expect(() => disposeObject3D(null)).not.toThrow();
    expect(() => disposeObject3D(undefined)).not.toThrow();
  });
});
