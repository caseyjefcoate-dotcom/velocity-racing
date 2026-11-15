import * as THREE from 'three';

/**
 * Car detail materials: procedural carbon-fibre twill (no UVs needed),
 * tyre sidewall lettering and shared helpers. Everything is generated in
 * code so there are no texture downloads.
 */

/**
 * Patches a standard/physical material with a 2x2 twill carbon weave computed
 * from object-space position (tri-planar). The weave fades to its average
 * tone in the distance so it never shimmers.
 */
export function applyCarbonWeave(mat: THREE.MeshStandardMaterial, towsPerMetre = 70) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWeave = { value: towsPerMetre };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObjPos;\nvarying vec3 vObjNrm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjPos = position;\nvObjNrm = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObjPos;\nvarying vec3 vObjNrm;\nuniform float uWeave;')
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        {
          vec3 an = abs(normalize(vObjNrm));
          vec2 p = an.x > an.y && an.x > an.z ? vObjPos.zy : (an.y > an.z ? vObjPos.xz : vObjPos.xy);
          p *= uWeave;
          vec2 cell = floor(p);
          vec2 f = fract(p);
          float warp = step(2.0, mod(cell.x + cell.y, 4.0));
          float fibre = mix(f.y, f.x, warp);
          float bundle = sin(fibre * 3.14159);
          float aa = clamp(1.0 - length(fwidth(p)) * 1.2, 0.0, 1.0);
          float tone = mix(1.0, mix(0.55, 1.35, warp * 0.35 + bundle * 0.65), aa);
          diffuseColor.rgb *= tone;
          roughnessFactor = clamp(roughnessFactor * mix(1.0, 0.7 + 0.6 * (1.0 - bundle), aa), 0.04, 1.0);
        }`,
      );
  };
  mat.customProgramCacheKey = () => `carbon-weave-${towsPerMetre}`;
  mat.needsUpdate = true;
  return mat;
}

let tyreWall: THREE.CanvasTexture | null = null;

/** White sidewall lettering (fictional tyre brand) on a transparent ring. u runs around the tyre. */
export function tyreWallTexture(): THREE.CanvasTexture {
  if (tyreWall) return tyreWall;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.font = '800 40px "Barlow Condensed", Arial Narrow, sans-serif';
  // two repeats of the brand around the tyre, with small spec text between
  for (const x of [256, 768]) {
    ctx.save();
    ctx.translate(x, 32);
    ctx.scale(1.25, 1);
    ctx.fillText('VELOCITY RACE', 0, 2);
    ctx.restore();
  }
  ctx.font = '600 20px "Barlow Condensed", Arial Narrow, sans-serif';
  for (const x of [512, 1000, 24]) ctx.fillText('SLICK 305/670 R18', x, 34);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.wrapS = THREE.RepeatWrapping;
  tyreWall = t;
  return t;
}
