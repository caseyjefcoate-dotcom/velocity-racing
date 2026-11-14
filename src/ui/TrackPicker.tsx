import { useMemo } from 'react';
import * as THREE from 'three';
import { LAYOUTS, type TrackLayout } from '../track/TrackDefinition';
import { THEMES } from '../track/Themes';
import { formatLap } from '../modes/RaceTypes';

interface Outline {
  d: string;
  viewBox: string;
  km: number;
  start: [number, number];
}

const outlineCache = new Map<string, Outline>();

/** SVG outline of a circuit (cached). Uses the same spline as the game. */
export function trackOutline(l: TrackLayout): Outline {
  const hit = outlineCache.get(l.id);
  if (hit) return hit;
  const curve = new THREE.CatmullRomCurve3(l.points.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal');
  const pts = curve.getSpacedPoints(180);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  let d = '';
  pts.forEach((p, i) => {
    d += `${i ? 'L' : 'M'}${p.x.toFixed(0)} ${p.z.toFixed(0)}`;
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z);
  });
  const pad = 60;
  const out: Outline = {
    d: d + 'Z',
    viewBox: `${minX - pad} ${minZ - pad} ${maxX - minX + pad * 2} ${maxZ - minZ + pad * 2}`,
    km: curve.getLength() / 1000,
    start: [l.points[0][0], l.points[0][1]],
  };
  outlineCache.set(l.id, out);
  return out;
}

export function TrackPicker(props: { value: string; onChange: (id: string) => void; bestLaps?: Record<string, number>; disabled?: boolean }) {
  const outlines = useMemo(() => LAYOUTS.map((l) => [l, trackOutline(l)] as const), []);
  return (
    <div className="track-picker">
      {outlines.map(([l, o]) => (
        <button
          key={l.id}
          className={`track-card theme-${l.theme} ${props.value === l.id ? 'active' : ''}`}
          disabled={props.disabled && props.value !== l.id}
          onClick={() => props.onChange(l.id)}
        >
          <svg viewBox={o.viewBox} className="track-svg" aria-hidden="true">
            <path d={o.d} className="ts-outline" />
            <path d={o.d} className="ts-line" />
            <circle cx={o.start[0]} cy={o.start[1]} r={26} className="ts-start" />
          </svg>
          <div className="track-meta">
            <strong>{l.short}</strong>
            <small>
              {THEMES[l.theme].label} · {o.km.toFixed(2)} km
              {props.bestLaps?.[l.id] !== undefined ? ` · PB ${formatLap(props.bestLaps[l.id])}` : ''}
            </small>
            <span>{l.blurb}</span>
          </div>
        </button>
      ))}
    </div>
  );
}
