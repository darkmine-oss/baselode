/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
// The plan-view mini-map shows the active section across the whole extent box.
import * as THREE from 'three';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SectionMark } from '../src/viz/Baselode3DHud.jsx';
import Baselode3DScene from '../src/viz/baselode3dScene.js';
import { SectionHelper, SliceHelper } from '../src/viz/sectionSliceHelpers.js';

// Extent 0..100 x 0..50, drawn 1:1 with north up (SVG y flipped).
const bounds = { minX: 0, maxX: 100, minY: 0, maxY: 50 };
const toX = (x) => x;
const toY = (y) => 50 - y;
const render = (section) => renderToStaticMarkup(
  createElement('svg', null, createElement(SectionMark, { section, bounds, toX, toY })),
);
const attrs = (html, tag) => {
  const m = html.match(new RegExp(`<${tag} ([^>]*)/?>`));
  return m ? Object.fromEntries([...m[1].matchAll(/([a-z0-9-]+)="([^"]*)"/g)].map(([, k, v]) => [k, v])) : null;
};

function makeContext() {
  const camera = new THREE.PerspectiveCamera(40, 2, 0.1, 10000);
  camera.position.set(100, 100, 100);
  return {
    camera,
    container: { clientWidth: 800, clientHeight: 400 },
    renderer: { clippingPlanes: [], localClippingEnabled: false },
    controls: { object: camera, target: new THREE.Vector3(), enableRotate: true, enabled: true, update() {} },
    flyControls: { object: camera, enabled: false },
    gizmo: { camera },
    _composer: { passes: [{ camera }] },
    controlMode: 'orbit',
  };
}
const hudSection = (ctx) => Baselode3DScene.prototype._hudSection.call(ctx);

describe('plan-view section mark', () => {
  it('draws an X section as a north-south line across the full box', () => {
    const line = attrs(render({ kind: 'section', axis: 'x', position: 30 }), 'line');
    expect(line).toMatchObject({ x1: '30', x2: '30', y1: '50', y2: '0' });
  });

  it('draws a Y section as an east-west line across the full box', () => {
    const line = attrs(render({ kind: 'section', axis: 'y', position: 20 }), 'line');
    expect(line).toMatchObject({ x1: '0', x2: '100', y1: '30', y2: '30' });
  });

  it('draws a slab as a band of its width, clipped to the box, with a centre line', () => {
    const html = render({ kind: 'slab', axis: 'x', position: 95, width: 20 });
    expect(attrs(html, 'rect')).toMatchObject({ x: '85', width: '15', y: '0', height: '50' });
    expect(attrs(html, 'line')).toMatchObject({ x1: '95', x2: '95' });
  });

  it('draws nothing without a section, and no line for one outside the box', () => {
    expect(render(null)).toBe('<svg></svg>');
    expect(attrs(render({ kind: 'section', axis: 'x', position: 150 }), 'line')).toBeNull();
  });
});

describe('getHudState section', () => {
  it('reports the active section and slab, and nothing once disabled', () => {
    const ctx = makeContext();
    expect(hudSection(ctx)).toBeNull();
    const section = new SectionHelper(ctx).enable('x', 25);
    expect(hudSection(ctx)).toEqual({ kind: 'section', axis: 'x', position: 25 });
    section.setPosition(40);
    expect(hudSection(ctx).position).toBe(40);
    const slab = new SliceHelper(ctx).enable('y', 12, 8);
    expect(hudSection(ctx)).toEqual({ kind: 'slab', axis: 'y', position: 12, width: 8 });
    slab.disable();
    expect(hudSection(ctx)).toBeNull();
  });
});
