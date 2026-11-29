import type { ConcretePreset } from '../graphics/GraphicsSettings';

export interface DeviceInfo {
  gpu: string;
  cores: number;
  memoryGB: number | null;
  isChromeOS: boolean;
  isMobile: boolean;
  integratedGPU: boolean;
  softwareRenderer: boolean;
  maxTextureSize: number;
  webgl2: boolean;
  recommended: ConcretePreset;
}

let cached: DeviceInfo | null = null;

/** Probes the browser/GPU once and recommends a graphics preset for AUTO. */
export function detectDevice(): DeviceInfo {
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  const gl = (canvas.getContext('webgl2') || canvas.getContext('webgl')) as WebGLRenderingContext | null;
  let gpu = 'Unknown GPU';
  let maxTextureSize = 2048;
  const webgl2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
  if (gl) {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    gpu = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
    maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
  const ua = navigator.userAgent;
  const cores = navigator.hardwareConcurrency || 4;
  const memoryGB = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? null;
  const isChromeOS = /CrOS/.test(ua);
  // iPadOS reports a Mac user agent; a Mac with a multi-touch screen is an iPad
  const isMobile = /Android|iPhone|iPad|Mobile/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const g = gpu.toLowerCase();
  const softwareRenderer = /swiftshader|llvmpipe|software|basic render/.test(g);
  const integratedGPU =
    /intel|uhd|iris|mali|adreno|powervr|apple gpu|videocore|vega \d+ graphics|radeon\(tm\) graphics|mediatek/.test(g) &&
    !/arc a\d/.test(g);
  const dedicatedHigh = /rtx|rx 6[7-9]|rx 7|rx 9|arc a7|radeon pro|m\d (max|pro)/.test(g);

  let score = 0;
  score += cores >= 12 ? 2 : cores >= 8 ? 1 : cores <= 4 ? -1 : 0;
  if (memoryGB !== null) score += memoryGB >= 8 ? 1 : memoryGB <= 4 ? -1 : 0;
  if (dedicatedHigh) score += 3;
  else if (!integratedGPU && !softwareRenderer) score += 1;
  if (integratedGPU) score -= 1;
  if (isChromeOS || isMobile) score -= 2;
  if (softwareRenderer) score -= 5;
  if (!webgl2) score -= 2;

  const recommended: ConcretePreset = score >= 4 ? 'ULTRA' : score >= 2 ? 'HIGH' : score >= 0 ? 'MEDIUM' : 'LOW';
  cached = { gpu, cores, memoryGB, isChromeOS, isMobile, integratedGPU, softwareRenderer, maxTextureSize, webgl2, recommended };
  return cached;
}
