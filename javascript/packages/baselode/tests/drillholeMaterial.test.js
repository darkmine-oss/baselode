/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { describe, expect, it } from 'vitest';
import { createDrillholeTubeMaterial, createDrillholeUniforms } from '../src/viz/drillholeMaterial.js';

// Words reserved in GLSL ES 1.00 or 3.00 that are easy to pick as names.
const RESERVED = [
  'active', 'asm', 'buffer', 'cast', 'centroid', 'class', 'common', 'enum', 'external', 'filter', 'fixed',
  'flat', 'goto', 'half', 'inline', 'input', 'interface', 'layout', 'long', 'namespace', 'noinline',
  'output', 'packed', 'partition', 'patch', 'public', 'sample', 'shared', 'short', 'sizeof', 'smooth',
  'static', 'superp', 'template', 'this', 'typedef', 'union', 'unsigned', 'using', 'volatile',
];

function injectedShaders() {
  const uniforms = createDrillholeUniforms();
  const material = createDrillholeTubeMaterial(uniforms);
  const shader = {
    uniforms: {},
    vertexShader: '#include <common>\n#include <begin_vertex>\n',
    fragmentShader: '#include <common>\nvec4 diffuseColor = vec4( diffuse, opacity );\n#include <emissivemap_fragment>\n',
  };
  material.onBeforeCompile(shader);
  // Code only: no comments or include directives.
  const code = (source) => source.replace(/\/\/.*$/gm, '').replace(/^\s*#include.*$/gm, '');
  return { uniforms, shader, vertex: code(shader.vertexShader), fragment: code(shader.fragmentShader) };
}

describe('createDrillholeTubeMaterial', () => {
  it('compiles as GLSL ES 1.00, so WebGL 1 renderers can use it', () => {
    const { vertex, fragment } = injectedShaders();
    for (const source of [vertex, fragment]) {
      expect(source).not.toMatch(/\btexelFetch\b|\btextureSize\b|\bivec[234]\b|%/);
      for (const word of RESERVED) expect(source).not.toMatch(new RegExp(`\\b${word}\\b`));
    }
  });

  it('defaults to the rectangular interval lookup for callers that supply their own textures', () => {
    const { uniforms, shader } = injectedShaders();
    expect(uniforms.uIntervalPacked.value).toBe(0);
    expect(uniforms.uHoleTexSize.value.x).toBe(0);
    expect(shader.uniforms.uIntervalPacked).toBe(uniforms.uIntervalPacked);
    expect(shader.fragmentShader).toContain('texture2D(intervals, vec2(md, legacyRow))');
  });
});
