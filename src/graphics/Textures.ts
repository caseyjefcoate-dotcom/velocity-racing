import { getBrand } from '../models/Brands';
import { drawLogo } from '../models/BrandArt';
import * as THREE from 'three';

/**
 * Procedurally generated, cached surface textures. Resolution follows the
 * active graphics preset; textures are disposed when the cache is cleared.
 */
export class TextureFactory {
  private cache = new Map<string, THREE.Texture>();
  constructor(private size: number, private anisotropy: number) {}

  private make(key: string, w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, srgb = true) {
    const existing = this.cache.get(key);
    if (existing) return existing;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    draw(ctx, w, h);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = this.anisotropy;
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    this.cache.set(key, tex);
    return tex;
  }

  private noise(ctx: CanvasRenderingContext2D, w: number, h: number, base: [number, number, number], amp: number, seed = 1) {
    const img = ctx.createImageData(w, h);
    let s = seed * 9301 + 49297;
    const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    for (let i = 0; i < w * h; i++) {
      const n = (rnd() - 0.5) * amp;
      img.data[i * 4] = base[0] + n;
      img.data[i * 4 + 1] = base[1] + n;
      img.data[i * 4 + 2] = base[2] + n;
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }

  /** Asphalt with aggregate speckle, tyre-rubbered racing line and edge lines. U across track, V along. */
  asphalt() {
    const s = this.size;
    return this.make('asphalt', s, s, (ctx, w, h) => {
      this.noise(ctx, w, h, [58, 58, 62], 34, 3);
      // aggregate stones
      for (let i = 0; i < w * h * 0.004; i++) {
        const v = 70 + Math.random() * 60;
        ctx.fillStyle = `rgba(${v},${v},${v + 4},0.6)`;
        ctx.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 1.5, 1 + Math.random() * 1.5);
      }
      // darker rubbered racing line through the middle and tyre streaks
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0.2, 'rgba(0,0,0,0)');
      grad.addColorStop(0.42, 'rgba(10,10,12,0.32)');
      grad.addColorStop(0.58, 'rgba(10,10,12,0.32)');
      grad.addColorStop(0.8, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 40; i++) {
        ctx.fillStyle = `rgba(15,15,18,${0.05 + Math.random() * 0.08})`;
        ctx.fillRect(w * (0.3 + Math.random() * 0.4), 0, w * 0.006 + Math.random() * w * 0.01, h);
      }
      // white edge lines
      ctx.fillStyle = '#e8e8e8';
      ctx.fillRect(w * 0.012, 0, w * 0.018, h);
      ctx.fillRect(w * 0.97, 0, w * 0.018, h);
    });
  }

  asphaltRoughness() {
    const s = this.size / 2;
    return this.make('asphalt-r', s, s, (ctx, w, h) => {
      this.noise(ctx, w, h, [215, 215, 215], 50, 7);
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0.25, 'rgba(0,0,0,0)');
      grad.addColorStop(0.5, 'rgba(60,60,60,0.45)');
      grad.addColorStop(0.75, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }, false);
  }

  /** Red/white kerb stripes along V. */
  kerb() {
    return this.make('kerb', 128, 256, (ctx, w, h) => {
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = i % 2 ? '#ecebe6' : '#c4131b';
        ctx.fillRect(0, (i * h) / 4, w, h / 4);
      }
      // raised ribs across the kerb
      for (let y = 0; y < h; y += h / 16) {
        ctx.fillStyle = 'rgba(0,0,0,0.13)';
        ctx.fillRect(0, y, w, h / 64);
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillRect(0, y + h / 64, w, h / 128);
      }
      // rubber pick-up near the track edge and grime
      const g = ctx.createLinearGradient(w, 0, 0, 0);
      g.addColorStop(0, 'rgba(20,20,22,0.45)');
      g.addColorStop(0.35, 'rgba(20,20,22,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      for (let i = 0; i < 500; i++) ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    });
  }

  grass() {
    const s = Math.max(128, this.size / 2);
    return this.make('grass', s, s, (ctx, w, h) => {
      this.noise(ctx, w, h, [128, 136, 104], 30, 11);
      // soft clumps
      for (let i = 0; i < 40; i++) {
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, w * (0.05 + Math.random() * 0.1));
        const tone = Math.random() < 0.5 ? '96,112,76' : '150,156,110';
        g.addColorStop(0, `rgba(${tone},0.35)`);
        g.addColorStop(1, `rgba(${tone},0)`);
        ctx.save();
        ctx.translate(Math.random() * w, Math.random() * h);
        ctx.fillStyle = g;
        ctx.fillRect(-w * 0.2, -h * 0.2, w * 0.4, h * 0.4);
        ctx.restore();
      }
      // individual blades
      for (let i = 0; i < w * h * 0.03; i++) {
        const g = 100 + Math.random() * 80;
        ctx.fillStyle = `rgba(${g * 0.8},${g},${g * 0.64},0.4)`;
        ctx.fillRect(Math.random() * w, Math.random() * h, 1, 2 + Math.random() * 3);
      }
    });
  }

  /** Desert sand with ripples and pebbles. */
  sand() {
    const s = Math.max(128, this.size / 2);
    return this.make('sand', s, s, (ctx, w, h) => {
      this.noise(ctx, w, h, [226, 200, 156], 22, 19);
      ctx.strokeStyle = 'rgba(150,110,70,0.12)';
      ctx.lineWidth = Math.max(1, w / 128);
      for (let y = 0; y < h; y += h / 14) {
        ctx.beginPath();
        for (let x = 0; x <= w; x += w / 32) ctx.lineTo(x, y + Math.sin(x * 0.05 + y) * h * 0.012);
        ctx.stroke();
      }
      for (let i = 0; i < w * h * 0.004; i++) {
        const v = 120 + Math.random() * 80;
        ctx.fillStyle = `rgba(${v},${v * 0.82},${v * 0.6},0.6)`;
        ctx.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5);
      }
    });
  }

  /** Mown stripes for the infield, used at a large scale. */
  grassStripes() {
    return this.make('grass-stripes', 256, 256, (ctx, w, h) => {
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = i % 2 ? '#4c7d34' : '#55893a';
        ctx.fillRect(0, (i * h) / 8, w, h / 8);
      }
    });
  }

  gravel() {
    const s = Math.max(128, this.size / 2);
    return this.make('gravel', s, s, (ctx, w, h) => {
      this.noise(ctx, w, h, [150, 134, 108], 40, 5);
      const n = w * h * 0.06;
      for (let i = 0; i < n; i++) {
        const x = Math.random() * w;
        const y = Math.random() * h;
        const r = 0.8 + Math.random() * 1.8;
        const v = 110 + Math.random() * 110;
        const warm = 0.85 + Math.random() * 0.2;
        ctx.fillStyle = `rgba(20,16,12,0.35)`;
        ctx.beginPath();
        ctx.arc(x + 0.6, y + 0.8, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgb(${v},${v * 0.9 * warm},${v * 0.74 * warm})`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  /** Asphalt run-off: lighter, worn tarmac with faint tyre marks and patch repairs. */
  runoff() {
    const s = Math.max(128, this.size / 2);
    return this.make('runoff', s, s, (ctx, w, h) => {
      this.noise(ctx, w, h, [92, 94, 98], 26, 13);
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = `rgba(${70 + Math.random() * 30},${72 + Math.random() * 30},${78 + Math.random() * 30},0.35)`;
        ctx.fillRect(Math.random() * w, Math.random() * h, w * (0.1 + Math.random() * 0.3), h * (0.05 + Math.random() * 0.2));
      }
      ctx.strokeStyle = 'rgba(25,25,28,0.25)';
      ctx.lineWidth = Math.max(2, w / 64);
      for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        const x = Math.random() * w;
        ctx.moveTo(x, 0);
        ctx.bezierCurveTo(x + w * 0.2, h * 0.3, x - w * 0.1, h * 0.6, x + w * 0.15, h);
        ctx.stroke();
      }
    });
  }

  concrete() {
    return this.make('concrete', 128, 128, (ctx, w, h) => {
      this.noise(ctx, w, h, [176, 176, 172], 24, 17);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(0, h - 3, w, 3);
      ctx.fillRect(0, 0, 2, h);
    });
  }

  /** Concrete barrier wall: weathered concrete, a branded panel band and a red/white top stripe. */
  barrier() {
    return this.make('barrier', 512, 64, (ctx, w, h) => {
      this.noise(ctx, w, h, [196, 196, 192], 22, 23);
      // panel joints
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      for (let x = 0; x < w; x += w / 4) ctx.fillRect(x, 0, 2, h);
      // streaky grime at the base
      const g = ctx.createLinearGradient(0, h, 0, h * 0.55);
      g.addColorStop(0, 'rgba(40,36,30,0.45)');
      g.addColorStop(1, 'rgba(40,36,30,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#17181c';
      ctx.fillRect(0, h * 0.3, w, h * 0.42);
      ctx.fillStyle = '#c4131b';
      ctx.fillRect(0, h * 0.06, w, h * 0.1);
      ctx.font = `800 ${h * 0.3}px "Barlow Condensed", Arial Narrow, sans-serif`;
      ctx.fillStyle = '#f2f2f2';
      ctx.textBaseline = 'middle';
      ctx.fillText('VELOCITY', w * 0.05, h * 0.52);
      ctx.fillText('VELOCITY', w * 0.55, h * 0.52);
    });
  }

  fence() {
    return this.make('fence', 64, 64, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(200,205,210,0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(w, h);
      ctx.moveTo(w, 0);
      ctx.lineTo(0, h);
      ctx.stroke();
    });
  }

  crowd() {
    return this.make('crowd', 512, 256, (ctx, w, h) => {
      ctx.fillStyle = '#2a2d33';
      ctx.fillRect(0, 0, w, h);
      const colors = ['#d1121b', '#f2f2f2', '#1d4ed8', '#f59e0b', '#16a34a', '#111', '#e5e7eb', '#9333ea', '#fde047'];
      const rows = 16;
      for (let r = 0; r < rows; r++) {
        const y = (r / rows) * h;
        ctx.fillStyle = '#3a3e46';
        ctx.fillRect(0, y + h / rows - 3, w, 3);
        for (let x = 2; x < w; x += 6 + Math.random() * 3) {
          if (Math.random() < 0.12) continue;
          ctx.fillStyle = colors[(Math.random() * colors.length) | 0];
          ctx.fillRect(x, y + 4, 4, h / rows - 8);
          ctx.fillStyle = '#d9b48f';
          ctx.fillRect(x + 0.5, y + 1, 3, 3);
        }
      }
    });
  }

  /** Trackside advertising board for an original fictional brand. */
  /** Advertising board for a (fictional) brand, using its logo art. */
  advert(brandId: string) {
    const brand = getBrand(brandId);
    return this.make(`ad-${brand.id}`, 512, 96, (ctx, w, h) => {
      drawLogo(ctx, brand, 0, 0, w, h, { board: true });
    });
  }
  checker() {
    return this.make('checker', 64, 64, (ctx, w, h) => {
      for (let y = 0; y < 8; y++)
        for (let x = 0; x < 8; x++) {
          ctx.fillStyle = (x + y) % 2 ? '#111' : '#f2f2f2';
          ctx.fillRect((x * w) / 8, (y * h) / 8, w / 8, h / 8);
        }
    });
  }

  glassFacade() {
    return this.make('glass', 256, 128, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#5d7a96');
      g.addColorStop(1, '#22313f');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#c9ced4';
      for (let x = 0; x < w; x += 32) ctx.fillRect(x, 0, 3, h);
      ctx.fillRect(0, h / 2 - 2, w, 4);
    });
  }

  garageDoors() {
    return this.make('garage', 512, 128, (ctx, w, h) => {
      ctx.fillStyle = '#e5e5e5';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 4; i++) {
        const x = (i * w) / 4 + 10;
        ctx.fillStyle = '#121316';
        ctx.fillRect(x, h * 0.18, w / 4 - 20, h * 0.82);
        ctx.fillStyle = '#d1121b';
        ctx.fillRect(x, h * 0.08, w / 4 - 20, h * 0.06);
        ctx.fillStyle = '#3b3f47';
        ctx.fillRect(x + 8, h * 0.6, w / 4 - 36, h * 0.4);
      }
    });
  }

  /** Emissive mask for the garage fronts: strip lights glowing inside each open garage. */
  garageGlow() {
    return this.make('garage-glow', 512, 128, (ctx, w, h) => {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 4; i++) {
        const x = (i * w) / 4 + 10;
        const g = ctx.createLinearGradient(0, h * 0.18, 0, h * 0.6);
        g.addColorStop(0, 'rgba(255,255,255,0.75)');
        g.addColorStop(1, 'rgba(255,255,255,0.05)');
        ctx.fillStyle = g;
        ctx.fillRect(x + 4, h * 0.2, w / 4 - 28, h * 0.4);
      }
    });
  }

  /** Braking marker board: 1, 2 or 3 diagonal stripes (100 / 200 / 300 m). */
  distanceBoard(n: number) {
    return this.make(`dist-${n}`, 128, 128, (ctx, w, h) => {
      ctx.fillStyle = '#f4f4f4';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#16244f';
      for (let k = 0; k < n; k++) {
        const off = (k - (n - 1) / 2) * w * 0.3;
        ctx.save();
        ctx.translate(w / 2 + off, h / 2);
        ctx.rotate(-0.5);
        ctx.fillRect(-w * 0.07, -h, w * 0.14, h * 2);
        ctx.restore();
      }
      ctx.strokeStyle = '#16244f';
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 3, w - 6, h - 6);
    });
  }

  /** Builds a tangent-space normal map from a greyscale height field drawn by `draw`. */
  private normalMap(key: string, w: number, h: number, strength: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) {
    const existing = this.cache.get(key);
    if (existing) return existing;
    const hc = document.createElement('canvas');
    hc.width = w;
    hc.height = h;
    const hctx = hc.getContext('2d', { willReadFrequently: true })!;
    draw(hctx, w, h);
    const src = hctx.getImageData(0, 0, w, h).data;
    const out = hctx.createImageData(w, h);
    const H = (x: number, y: number) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        // Sobel gradient, wrapping so the map tiles seamlessly
        const dx = H(x + 1, y - 1) + 2 * H(x + 1, y) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x - 1, y) - H(x - 1, y + 1);
        const dy = H(x - 1, y + 1) + 2 * H(x, y + 1) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x, y - 1) - H(x + 1, y - 1);
        let nx = -dx * strength;
        let ny = -dy * strength;
        let nz = 1;
        const l = Math.hypot(nx, ny, nz);
        nx /= l;
        ny /= l;
        nz /= l;
        const i = (y * w + x) * 4;
        out.data[i] = (nx * 0.5 + 0.5) * 255;
        out.data[i + 1] = (ny * 0.5 + 0.5) * 255;
        out.data[i + 2] = (nz * 0.5 + 0.5) * 255;
        out.data[i + 3] = 255;
      }
    }
    hctx.putImageData(out, 0, 0);
    const tex = new THREE.CanvasTexture(hc);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = this.anisotropy;
    tex.colorSpace = THREE.NoColorSpace;
    this.cache.set(key, tex);
    return tex;
  }

  /** Asphalt micro-relief: exposed aggregate stones in a fine bitumen matrix. */
  asphaltNormal() {
    const s = Math.min(1024, this.size);
    return this.normalMap('asphalt-n', s, s, 2.2, (ctx, w, h) => {
      this.noise(ctx, w, h, [128, 128, 128], 40, 31);
      for (let i = 0; i < w * h * 0.012; i++) {
        const v = 150 + Math.random() * 105;
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.beginPath();
        ctx.arc(Math.random() * w, Math.random() * h, 0.6 + Math.random() * 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  /** Raised ribs across the kerb, matching the painted kerb texture (16 per tile). */
  kerbNormal() {
    return this.normalMap('kerb-n', 64, 256, 3, (ctx, w, h) => {
      for (let y = 0; y < h; y++) {
        const t = (y % (h / 16)) / (h / 16);
        const v = 90 + Math.sin(t * Math.PI) * 140;
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(0, y, w, 1);
      }
    });
  }

  /** Grass / sand relief: clumpy blades or wind ripples. */
  groundNormal(sand: boolean) {
    const s = Math.max(128, Math.min(512, this.size / 2));
    return this.normalMap(sand ? 'sand-n' : 'grass-n', s, s, sand ? 1.4 : 2.4, (ctx, w, h) => {
      this.noise(ctx, w, h, [128, 128, 128], 60, sand ? 41 : 43);
      if (sand) {
        ctx.strokeStyle = 'rgba(230,230,230,0.35)';
        ctx.lineWidth = Math.max(2, w / 40);
        for (let y = 0; y < h; y += h / 10) {
          ctx.beginPath();
          for (let x = 0; x <= w; x += w / 32) ctx.lineTo(x, y + Math.sin((x / w) * Math.PI * 4) * h * 0.02);
          ctx.stroke();
        }
      } else {
        for (let i = 0; i < w * h * 0.05; i++) {
          const v = Math.random() < 0.5 ? 40 : 220;
          ctx.fillStyle = `rgba(${v},${v},${v},0.5)`;
          ctx.fillRect(Math.random() * w, Math.random() * h, 1, 2 + Math.random() * 3);
        }
      }
    });
  }

  /** Soft radial blob for cheap contact shadows (LOW preset). */
  blob() {
    return this.make('blob', 64, 64, (ctx, w, h) => {
      const g = ctx.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(0,0,0,0.75)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    });
  }

  dispose() {
    this.cache.forEach((t) => t.dispose());
    this.cache.clear();
  }
}
