// Procedural brand logos (browser only: uses Canvas 2D).
import type { Brand, BrandFont, BrandIcon } from './Brands';

const FONTS: Record<BrandFont, (size: number, italic: boolean) => string> = {
  condensed: (s, i) => `${i ? 'italic ' : ''}800 ${s}px "Barlow Condensed", "Arial Narrow", sans-serif`,
  wide: (s, i) => `${i ? 'italic ' : ''}700 ${s}px "Barlow", "Segoe UI", sans-serif`,
  serif: (s, i) => `${i ? 'italic ' : ''}600 ${s}px Georgia, "Times New Roman", serif`,
  rounded: (s, i) => `${i ? 'italic ' : ''}800 ${s}px "Barlow", "Trebuchet MS", sans-serif`,
};

/** Draws a brand icon centred in a size×size box at (x, y). */
function drawIcon(ctx: CanvasRenderingContext2D, icon: BrandIcon, x: number, y: number, size: number, fg: string, hi: string) {
  const s = size / 2;
  ctx.save();
  ctx.translate(x + s, y + s);
  ctx.fillStyle = fg;
  ctx.strokeStyle = fg;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const poly = (pts: number[][], fill = fg) => {
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i ? ctx.lineTo(px * s, py * s) : ctx.moveTo(px * s, py * s)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  switch (icon) {
    case 'bolt':
      poly([[0.15, -1], [-0.6, 0.12], [-0.05, 0.12], [-0.2, 1], [0.62, -0.18], [0.06, -0.18], [0.3, -1]], hi);
      break;
    case 'flame':
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.bezierCurveTo(0.9 * s, -0.2 * s, 0.75 * s, 0.95 * s, 0, s);
      ctx.bezierCurveTo(-0.75 * s, 0.95 * s, -0.8 * s, 0.1 * s, -0.25 * s, -0.35 * s);
      ctx.bezierCurveTo(-0.2 * s, 0.05 * s, 0.05 * s, 0.1 * s, 0, -s);
      ctx.fillStyle = hi;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, 0.5 * s, 0.32 * s, 0, Math.PI * 2);
      ctx.fillStyle = fg;
      ctx.fill();
      break;
    case 'chevron':
      for (const off of [-0.55, 0.15]) poly([[off - 0.25, -0.9], [off + 0.25, -0.9], [off + 0.75, 0], [off + 0.25, 0.9], [off - 0.25, 0.9], [off + 0.25, 0]], off < 0 ? fg : hi);
      break;
    case 'wave':
      ctx.lineWidth = 0.22 * s;
      for (const [dy, col] of [[-0.35, hi], [0.3, fg]] as const) {
        ctx.strokeStyle = col;
        ctx.beginPath();
        ctx.moveTo(-0.95 * s, dy * s);
        ctx.bezierCurveTo(-0.45 * s, (dy - 0.7) * s, 0.0, (dy + 0.7) * s, 0.95 * s, dy * s);
        ctx.stroke();
      }
      break;
    case 'orbit':
      ctx.beginPath();
      ctx.arc(0, 0, 0.42 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 0.13 * s;
      ctx.strokeStyle = hi;
      ctx.beginPath();
      ctx.ellipse(0, 0, 0.98 * s, 0.38 * s, -0.45, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case 'crown':
      poly([[-0.9, 0.6], [-0.9, -0.5], [-0.45, 0.05], [0, -0.75], [0.45, 0.05], [0.9, -0.5], [0.9, 0.6]], hi);
      ctx.fillStyle = fg;
      ctx.fillRect(-0.9 * s, 0.68 * s, 1.8 * s, 0.18 * s);
      break;
    case 'wing':
      for (let k = 0; k < 3; k++) poly([[-1, -0.55 + k * 0.42], [0.95, -0.85 + k * 0.42], [0.55, -0.6 + k * 0.42], [-1, -0.32 + k * 0.42]], k === 0 ? hi : fg);
      break;
    case 'sun':
      ctx.fillStyle = hi;
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        ctx.save();
        ctx.rotate(a);
        ctx.fillRect(-0.07 * s, -0.98 * s, 0.14 * s, 0.32 * s);
        ctx.restore();
      }
      ctx.beginPath();
      ctx.arc(0, 0, 0.52 * s, 0, Math.PI * 2);
      ctx.fillStyle = fg;
      ctx.fill();
      break;
    case 'shield':
      ctx.beginPath();
      ctx.moveTo(-0.8 * s, -0.85 * s);
      ctx.lineTo(0.8 * s, -0.85 * s);
      ctx.lineTo(0.8 * s, 0.05 * s);
      ctx.quadraticCurveTo(0.7 * s, 0.7 * s, 0, s);
      ctx.quadraticCurveTo(-0.7 * s, 0.7 * s, -0.8 * s, 0.05 * s);
      ctx.closePath();
      ctx.fillStyle = hi;
      ctx.fill();
      ctx.fillStyle = fg;
      ctx.fillRect(-0.12 * s, -0.6 * s, 0.24 * s, 1.2 * s);
      ctx.fillRect(-0.5 * s, -0.25 * s, 1.0 * s, 0.22 * s);
      break;
    case 'bubbles':
      for (const [bx, by, r, col] of [[-0.35, 0.35, 0.5, fg], [0.45, -0.1, 0.36, hi], [0.05, -0.65, 0.24, fg]] as const) {
        ctx.beginPath();
        ctx.arc(bx * s, by * s, r * s, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();
      }
      break;
    case 'hex': {
      const hex = (r: number) => Array.from({ length: 6 }, (_, k) => [Math.cos((k / 6) * Math.PI * 2 + Math.PI / 6) * r, Math.sin((k / 6) * Math.PI * 2 + Math.PI / 6) * r]);
      poly(hex(1), hi);
      poly(hex(0.55), fg);
      break;
    }
    case 'diamond':
      poly([[0, -1], [0.8, -0.25], [0, 1], [-0.8, -0.25]], hi);
      poly([[0, -1], [0.3, -0.25], [0, 1], [-0.3, -0.25]], fg);
      break;
    case 'peak':
      poly([[-1, 0.8], [-0.25, -0.75], [0.15, 0.05], [0.45, -0.35], [1, 0.8]], hi);
      poly([[-0.25, -0.75], [-0.05, -0.33], [-0.42, -0.4]], fg);
      break;
    case 'play':
      ctx.beginPath();
      ctx.arc(0, 0, s, 0, Math.PI * 2);
      ctx.fillStyle = hi;
      ctx.fill();
      poly([[-0.3, -0.5], [0.55, 0], [-0.3, 0.5]], fg);
      break;
    case 'v':
      poly([[-1, -0.85], [-0.45, -0.85], [0, 0.35], [0.45, -0.85], [1, -0.85], [0.25, 0.95], [-0.25, 0.95]], hi);
      break;
  }
  ctx.restore();
}

export interface LogoOptions {
  /** Draw the brand's coloured board behind the logo (trackside ads). */
  board?: boolean;
  /** Override the logo colour (used on car panels for contrast). */
  fg?: string;
  hi?: string;
  /** Icon on its own, no wordmark. */
  iconOnly?: boolean;
}

/** Draws the brand logo fitted inside the box (x, y, w, h). */
export function drawLogo(ctx: CanvasRenderingContext2D, brand: Brand, x: number, y: number, w: number, h: number, opts: LogoOptions = {}) {
  const [bg, fg0, hi0] = brand.colors;
  const fg = opts.fg ?? fg0;
  const hi = opts.hi ?? hi0;
  if (opts.board) {
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, w, h);
    // subtle highlight strip
    ctx.fillStyle = hi;
    ctx.globalAlpha = 0.9;
    ctx.fillRect(x, y + h - h * 0.08, w, h * 0.08);
    ctx.globalAlpha = 1;
  }
  const pad = h * 0.14;
  const iconSize = h - pad * 2;
  if (opts.iconOnly) {
    drawIcon(ctx, brand.icon, x + (w - iconSize) / 2, y + pad, iconSize, fg, hi);
    return;
  }
  // measure the wordmark and centre icon + text as a group
  let size = h * 0.62;
  const font = FONTS[brand.font];
  ctx.font = font(size, brand.italic);
  const maxText = w - iconSize - pad * 3;
  let tw = ctx.measureText(brand.name).width;
  if (brand.font === 'wide') {
    // wide fonts: add tracking
    tw += brand.name.length * size * 0.08;
  }
  if (tw > maxText) {
    size *= maxText / tw;
    ctx.font = font(size, brand.italic);
    tw = maxText;
  }
  const groupW = iconSize + pad * 0.8 + tw;
  const gx = x + (w - groupW) / 2;
  drawIcon(ctx, brand.icon, gx, y + pad, iconSize, fg, hi);
  ctx.fillStyle = fg;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const ty = y + h / 2 + size * 0.04;
  if (brand.font === 'wide') {
    let cx = gx + iconSize + pad * 0.8;
    for (const ch of brand.name) {
      ctx.fillText(ch, cx, ty);
      cx += ctx.measureText(ch).width + size * 0.08;
    }
  } else {
    ctx.fillText(brand.name, gx + iconSize + pad * 0.8, ty);
  }
}
