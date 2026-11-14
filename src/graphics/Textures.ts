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
    return this.make('kerb', 64, 256, (ctx, w, h) => {
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = i % 2 ? '#f2f2f2' : '#c8141c';
        ctx.fillRect(0, (i * h) / 4, w, h / 4);
      }
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      for (let i = 0; i < 300; i++) ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    });
  }

  grass() {
    const s = Math.max(128, this.size / 2);
    return this.make('grass', s, s, (ctx, w, h) => {
      this.noise(ctx, w, h, [62, 104, 44], 28, 11);
      for (let i = 0; i < w * h * 0.02; i++) {
        const g = 90 + Math.random() * 60;
        ctx.fillStyle = `rgba(${g * 0.55},${g},${g * 0.4},0.35)`;
        ctx.fillRect(Math.random() * w, Math.random() * h, 1, 2 + Math.random() * 2);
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
      this.noise(ctx, w, h, [168, 150, 120], 60, 5);
      for (let i = 0; i < w * h * 0.03; i++) {
        const v = 120 + Math.random() * 100;
        ctx.fillStyle = `rgb(${v},${v * 0.9},${v * 0.75})`;
        ctx.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5);
      }
    });
  }

  runoff() {
    const s = Math.max(128, this.size / 2);
    return this.make('runoff', s, s, (ctx, w, h) => {
      this.noise(ctx, w, h, [72, 92, 128], 22, 13);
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

  /** Barrier wall with a branded band. */
  barrier() {
    return this.make('barrier', 512, 64, (ctx, w, h) => {
      ctx.fillStyle = '#d9d9d9';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#1a1a1d';
      ctx.fillRect(0, h * 0.35, w, h * 0.4);
      ctx.fillStyle = '#d1121b';
      ctx.fillRect(0, h * 0.75, w, h * 0.08);
      ctx.font = `800 ${h * 0.3}px "Barlow Condensed", Arial Narrow, sans-serif`;
      ctx.fillStyle = '#fff';
      ctx.textBaseline = 'middle';
      ctx.fillText('VELOCITY', w * 0.05, h * 0.55);
      ctx.fillText('VELOCITY', w * 0.55, h * 0.55);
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
