/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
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
  it('keeps hole colours out of tone mapping, so tubes match the line LOD', () => {
    expect(createDrillholeTubeMaterial(createDrillholeUniforms()).toneMapped).toBe(false);
  });

  it('limits lighting to neutral shading and selects by width without bleaching other traces', () => {
    const material = createDrillholeTubeMaterial(createDrillholeUniforms());
    const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
    material.onBeforeCompile(shader);
    const { vertexShader, fragmentShader } = shader;
    expect(vertexShader).toContain('baselodeRadius *= uSelectedBoost');
    expect(fragmentShader).not.toContain('uSelected');
    expect(fragmentShader).toContain('mix(uGhostColor, baselodeColor, uGhostMix)');
    expect(fragmentShader).toContain('vec4 diffuseColor = vec4( baselodeColor * diffuse, opacity );');
    const shade = fragmentShader.indexOf('gl_FragColor.rgb = diffuseColor.rgb * mix(0.76, 1.0, clamp(baselodeLight, 0.0, 1.0))');
    expect(shade).toBeGreaterThan(fragmentShader.indexOf('#include <opaque_fragment>'));
    expect(shade).toBeLessThan(fragmentShader.indexOf('#include <colorspace_fragment>'));
  });

  it("takes the scene's environment map so its own envMapIntensity applies", () => {
    const envMap = new THREE.Texture();
    const material = createDrillholeTubeMaterial(createDrillholeUniforms(), { envMap });
    expect(material.envMap).toBe(envMap);
    expect(material.envMapIntensity).toBe(0.7);
    expect(createDrillholeTubeMaterial(createDrillholeUniforms()).envMap).toBeNull();
  });

  it('compiles as GLSL ES 1.00, so WebGL 1 renderers can use it', () => {
    const { vertex, fragment } = injectedShaders();
    for (const source of [vertex, fragment]) {
      expect(source).not.toMatch(/\btexelFetch\b|\btextureSize\b|\bivec[234]\b|%/);
      for (const word of RESERVED) expect(source).not.toMatch(new RegExp(`\\b${word}\\b`));
    }
  });

  it('samples the data textures at high precision where the GPU has it', () => {
    const { shader } = injectedShaders();
    expect(shader.fragmentShader).toMatch(/#ifdef GL_FRAGMENT_PRECISION_HIGH\s+#define BASELODE_DATA highp\s+#else\s+#define BASELODE_DATA mediump/);
    for (const name of ['uIntervalTex', 'uIntervalTexPrev', 'uIntervalLayout', 'uIntervalLayoutPrev', 'uHoleTex']) {
      expect(shader.fragmentShader).toContain(`uniform BASELODE_DATA sampler2D ${name};`);
    }
    expect(shader.fragmentShader).toContain('BASELODE_DATA sampler2D holeRows');
    // and do the address arithmetic at that precision too
    for (const declaration of [
      'varying BASELODE_DATA float vHole;',
      'varying BASELODE_DATA float vMdNorm;',
      'uniform BASELODE_DATA vec2 uHoleTexSize;',
      'uniform BASELODE_DATA vec2 uIntervalTexSize;',
      'BASELODE_DATA vec2 baselodeTexelUv(BASELODE_DATA float column, BASELODE_DATA float row, BASELODE_DATA vec2 size)',
      'BASELODE_DATA vec4 row = texture2D(holeRows, holeUv);',
      'BASELODE_DATA float wraps = baselodeWholeDiv(column, size.x);',
      'min(baselodeWholeDiv(fullTexel, row.w), row.z - 1.0)',
      'BASELODE_DATA float column =',
      'BASELODE_DATA float baselodeIndex = floor(vHole + 0.5);',
      'BASELODE_DATA vec2 baselodeHoleUv',
    ]) expect(shader.fragmentShader).toContain(declaration);
  });

  it('defaults to the rectangular interval lookup for callers that supply their own textures', () => {
    const { uniforms, shader } = injectedShaders();
    expect(uniforms.uIntervalPacked.value).toBe(0);
    expect(uniforms.uHoleTexSize.value.x).toBe(0);
    expect(shader.uniforms.uIntervalPacked).toBe(uniforms.uIntervalPacked);
    expect(shader.fragmentShader).toContain('texture2D(intervals, vec2(md, legacyRow))');
  });
});
