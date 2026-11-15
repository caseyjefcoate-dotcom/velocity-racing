// Paints livery artwork with Canvas 2D.
//
// Livery panels on every car use side-projected UVs: u runs nose (0) → tail (1)
// and v runs ground (0) → top of the car (1). So a livery is drawn as a side view:
// canvas x = nose → tail, canvas top = top of the car. Patterns are drawn here;
// sponsor logos and race numbers go on separate decal planes so text always
// reads the right way round on both sides of the car.

import * as THREE from 'three';
import type { Livery } from './Liveries';
import { getBrand } from './Brands';
import { drawLogo } from './BrandArt';

const W = 1024;
const H = 256;

function rng(seed: number) {
  let s = seed * 9301 + 49297;
  return () => ((s = (s * 9301 + 49297) % 233280) / 233280);
}

function hash(str: string) {
  let h = 7;
  for (const c of str) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

/** Relative luminance 0..1 of a #rrggbb colour. */
export function luminance(hex: string) {
  const c = new THREE.Color(hex);
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}

/** Draws the livery pattern into ctx at size w×h (side view). */
export function drawLiveryPattern(ctx: CanvasRenderingContext2D, l: Livery, w = W, h = H) {
  const r = rng(hash(l.id));
  // canvas helpers: X(u) nose→tail, Y(v) bottom→top
  const X = (u: number) => u * w;
  const Y = (v: number) => (1 - v) * h;
  const poly = (pts: [number, number][], color: string) => {
    ctx.beginPath();
    pts.forEach(([u, v], i) => (i ? ctx.lineTo(X(u), Y(v)) : ctx.moveTo(X(u), Y(v))));
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  };
  const line = (pts: [number, number][], color: string, width: number) => {
    ctx.beginPath();
    pts.forEach(([u, v], i) => (i ? ctx.lineTo(X(u), Y(v)) : ctx.moveTo(X(u), Y(v))));
    ctx.strokeStyle = color;
    ctx.lineWidth = width * h;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
  };

  ctx.fillStyle = l.primary;
  ctx.fillRect(0, 0, w, h);

  switch (l.pattern) {
    case 'arrow': {
      // a big arrowhead pointing at the nose, sweeping back over the sidepods
      poly([[0.28, 0.48], [0.62, 0.95], [1.05, 0.95], [1.05, 0.62], [0.72, 0.62]], l.secondary);
      poly([[0.32, 0.48], [0.62, 0.86], [0.66, 0.86], [0.38, 0.48]], l.accent);
      poly([[0.28, 0.46], [0.72, 0.0], [1.05, 0.0], [1.05, 0.3], [0.7, 0.3]], l.secondary);
      poly([[0.33, 0.46], [0.72, 0.08], [0.76, 0.08], [0.39, 0.46]], l.accent);
      break;
    }
    case 'fade': {
      // colour fade nose → tail through a halftone dot transition
      const g = ctx.createLinearGradient(X(0.35), 0, X(0.75), 0);
      g.addColorStop(0, l.primary);
      g.addColorStop(1, l.secondary);
      ctx.fillStyle = g;
      ctx.fillRect(X(0.35), 0, X(0.4), h);
      ctx.fillStyle = l.secondary;
      ctx.fillRect(X(0.75), 0, w, h);
      for (let u = 0.2; u < 0.42; u += 0.012)
        for (let v = 0.02; v < 1; v += 0.05) {
          const rad = ((u - 0.2) / 0.22) * 0.018 * h;
          ctx.beginPath();
          ctx.arc(X(u), Y(v + ((Math.round(u / 0.012) % 2) * 0.025)), rad, 0, Math.PI * 2);
          ctx.fillStyle = l.secondary;
          ctx.fill();
        }
      line([[0.05, 0.52], [1, 0.52]], l.accent, 0.035);
      break;
    }
    case 'split': {
      // diagonal split: upper-front in primary, lower-rear in secondary, accent edge
      poly([[0.15, 0.0], [0.62, 1.0], [1.05, 1.0], [1.05, 0.0]], l.secondary);
      line([[0.13, -0.05], [0.6, 1.05]], l.accent, 0.06);
      line([[0.2, -0.05], [0.67, 1.05]], l.accent, 0.018);
      break;
    }
    case 'stripes': {
      // twin racing stripes along the length
      ctx.fillStyle = l.secondary;
      ctx.fillRect(0, Y(0.3), w, Y(0) - Y(0.3));
      for (const [v, t, c] of [[0.6, 0.09, l.accent], [0.47, 0.035, l.accent], [0.72, 0.02, l.secondary]] as const) {
        ctx.fillStyle = c;
        ctx.fillRect(0, Y(v + t / 2), w, t * h);
      }
      break;
    }
    case 'flash': {
      // lightning flash running from the nose over the sidepod
      poly([[0.0, 0.42], [0.36, 0.62], [0.33, 0.5], [0.68, 0.72], [0.62, 0.55], [1.05, 0.78], [1.05, 0.62], [0.66, 0.42], [0.69, 0.55], [0.37, 0.36], [0.4, 0.48], [0.0, 0.3]], l.secondary);
      poly([[0.0, 0.38], [0.36, 0.56], [0.35, 0.53], [0.0, 0.34]], l.accent);
      poly([[0.62, 0.52], [1.05, 0.74], [1.05, 0.7], [0.63, 0.49]], l.accent);
      ctx.fillStyle = l.secondary;
      ctx.fillRect(0, Y(0.16), w, Y(0) - Y(0.16));
      break;
    }
    case 'halftone': {
      // dots growing toward the rear with a solid tail
      ctx.fillStyle = l.secondary;
      ctx.fillRect(X(0.82), 0, w, h);
      for (let u = 0.25; u < 0.84; u += 0.016)
        for (let v = 0.0; v < 1.05; v += 0.06) {
          const rad = Math.pow((u - 0.25) / 0.59, 1.4) * 0.03 * h;
          ctx.beginPath();
          ctx.arc(X(u), Y(v + ((Math.round(u / 0.016) % 2) * 0.03)), rad, 0, Math.PI * 2);
          ctx.fillStyle = l.secondary;
          ctx.fill();
        }
      line([[0, 0.25], [1, 0.25]], l.accent, 0.03);
      break;
    }
    case 'shards': {
      // angular shards in secondary and accent
      for (let k = 0; k < 9; k++) {
        const u0 = 0.12 + k * 0.1 + r() * 0.04;
        const up = k % 2 === 0;
        const color = k % 3 === 1 ? l.accent : l.secondary;
        poly(
          up
            ? [[u0, 0.0], [u0 + 0.16 + r() * 0.06, 0.0], [u0 + 0.05, 0.55 + r() * 0.35]]
            : [[u0, 1.0], [u0 + 0.18 + r() * 0.05, 1.0], [u0 + 0.1, 0.4 - r() * 0.2]],
          color,
        );
      }
      break;
    }
    case 'band': {
      // a bold diagonal band across the middle of the car
      poly([[0.36, 0.0], [0.56, 0.0], [0.7, 1.0], [0.5, 1.0]], l.secondary);
      poly([[0.33, 0.0], [0.36, 0.0], [0.5, 1.0], [0.47, 1.0]], l.accent);
      poly([[0.56, 0.0], [0.59, 0.0], [0.73, 1.0], [0.7, 1.0]], l.accent);
      ctx.fillStyle = l.secondary;
      ctx.fillRect(X(0.88), 0, w, h);
      break;
    }
    case 'pinstripe': {
      // elegant flowing pinstripes and a dark lower body
      ctx.fillStyle = l.secondary;
      ctx.globalAlpha = 0.95;
      ctx.beginPath();
      ctx.moveTo(0, Y(0.25));
      ctx.bezierCurveTo(X(0.3), Y(0.2), X(0.5), Y(0.45), X(1.05), Y(0.38));
      ctx.lineTo(X(1.05), h);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
      for (const [dv, wdt] of [[0.04, 0.012], [0.07, 0.006]] as const) {
        ctx.beginPath();
        ctx.moveTo(0, Y(0.25 + dv));
        ctx.bezierCurveTo(X(0.3), Y(0.2 + dv), X(0.5), Y(0.45 + dv), X(1.05), Y(0.38 + dv));
        ctx.strokeStyle = l.accent;
        ctx.lineWidth = wdt * h;
        ctx.stroke();
      }
      break;
    }
  }
  // darker underside gives the body depth on every livery
  const shade = ctx.createLinearGradient(0, Y(0.22), 0, h);
  shade.addColorStop(0, 'rgba(0,0,0,0)');
  shade.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, Y(0.22), w, h - Y(0.22));
}

const patternCache = new Map<string, THREE.CanvasTexture>();

/** Body texture for a livery (cached). */
export function liveryTexture(l: Livery, anisotropy: number, scale = 1): THREE.CanvasTexture {
  const key = `${l.id}@${scale}`;
  const hit = patternCache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = W * scale;
  c.height = H * scale;
  const ctx = c.getContext('2d')!;
  ctx.scale(scale, scale); // high presets paint the same design at 2x resolution
  drawLiveryPattern(ctx, l);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  patternCache.set(key, t);
  return t;
}

export type DecalKind = 'title' | 'sponsor1' | 'sponsor2' | 'number';

const decalCache = new Map<string, THREE.CanvasTexture>();

/**
 * Logo or number decal, coloured for contrast with the panel underneath.
 * Transparent background; 4:1 aspect (number decals 2:1).
 */
export function decalTexture(l: Livery, kind: DecalKind, panel: string): THREE.CanvasTexture {
  const key = `${l.id}|${kind}|${panel}`;
  const hit = decalCache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  const isNumber = kind === 'number';
  c.width = isNumber ? 256 : 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const dark = luminance(panel) < 0.45;
  if (isNumber) {
    ctx.font = `italic 800 112px "Barlow Condensed", "Arial Narrow", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 10;
    ctx.strokeStyle = dark ? '#000000' : '#ffffff';
    ctx.strokeText(String(l.number), 128, 68);
    ctx.fillStyle = luminance(l.accent) > 0.12 && Math.abs(luminance(l.accent) - luminance(panel)) > 0.25 ? l.accent : dark ? '#ffffff' : '#111111';
    ctx.fillText(String(l.number), 128, 68);
  } else {
    const brand = getBrand(kind === 'title' ? l.title : kind === 'sponsor1' ? l.sponsors[0] : l.sponsors[1]);
    // logo in its own colours if it stands out from the panel, otherwise mono
    const own = brand.colors[1];
    const contrast = Math.abs(luminance(own) - luminance(panel));
    const fg = contrast > 0.3 ? own : dark ? '#ffffff' : '#111111';
    const hi = Math.abs(luminance(brand.colors[2]) - luminance(panel)) > 0.2 ? brand.colors[2] : fg;
    drawLogo(ctx, brand, 8, 8, 496, 112, { fg, hi });
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  decalCache.set(key, t);
  return t;
}

/** Small preview image (data URL) for the garage: pattern + title logo. */
const thumbCache = new Map<string, string>();
export function liveryThumb(l: Livery): string {
  const hit = thumbCache.get(l.id);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = 240;
  c.height = 72;
  const ctx = c.getContext('2d')!;
  // crop the middle of the car (cockpit → sidepods) where the design is busiest
  const full = document.createElement('canvas');
  full.width = 512;
  full.height = 128;
  drawLiveryPattern(full.getContext('2d')!, l, 512, 128);
  ctx.drawImage(full, 512 * 0.18, 0, 512 * 0.6, 128, 0, 0, 240, 72);
  const brand = getBrand(l.title);
  const own = brand.colors[1];
  const fg = Math.abs(luminance(own) - luminance(l.primary)) > 0.3 ? own : luminance(l.primary) < 0.45 ? '#ffffff' : '#111111';
  drawLogo(ctx, brand, 30, 20, 180, 34, { fg });
  const url = c.toDataURL('image/png');
  thumbCache.set(l.id, url);
  return url;
}
