// Fictional sponsor brands. Every name, mark and colour scheme is invented for
// VELOCITY. Logos are drawn procedurally with Canvas 2D so they stay sharp at
// any size and need no image assets.

export type BrandIcon =
  | 'bolt'
  | 'flame'
  | 'chevron'
  | 'wave'
  | 'orbit'
  | 'crown'
  | 'wing'
  | 'sun'
  | 'shield'
  | 'bubbles'
  | 'hex'
  | 'diamond'
  | 'peak'
  | 'play'
  | 'v';

export type BrandFont = 'condensed' | 'wide' | 'serif' | 'rounded';

export interface Brand {
  id: string;
  name: string;
  /** What they sell, shown in the garage. */
  category: string;
  icon: BrandIcon;
  font: BrandFont;
  italic: boolean;
  /** board background, logo colour, highlight */
  colors: [string, string, string];
}

export const BRANDS: Brand[] = [
  { id: 'velocity', name: 'VELOCITY', category: 'Works team', icon: 'v', font: 'condensed', italic: true, colors: ['#0b0b0d', '#ffffff', '#e10600'] },
  { id: 'voltrex', name: 'VOLTREX', category: 'Energy drink', icon: 'bolt', font: 'condensed', italic: true, colors: ['#0d0d0f', '#f5e400', '#00b3ff'] },
  { id: 'novafuel', name: 'NOVAFUEL', category: 'Performance fuel', icon: 'flame', font: 'wide', italic: false, colors: ['#ffffff', '#14213d', '#ff6a13'] },
  { id: 'apexon', name: 'APEXON', category: 'Racing tyres', icon: 'chevron', font: 'condensed', italic: true, colors: ['#ffd60a', '#111111', '#1d3fbb'] },
  { id: 'kynetiq', name: 'kynetiq', category: 'Mobile network', icon: 'wave', font: 'rounded', italic: false, colors: ['#5b2bd6', '#ffffff', '#12e2c8'] },
  { id: 'orbytal', name: 'ORBYTAL', category: 'Satellite internet', icon: 'orbit', font: 'wide', italic: false, colors: ['#0b1d4d', '#ffffff', '#2ee6ff'] },
  { id: 'halcyra', name: 'Halcyra', category: 'Swiss-style watches', icon: 'crown', font: 'serif', italic: false, colors: ['#0f3d2e', '#f4ecd6', '#d4af37'] },
  { id: 'zephra', name: 'ZEPHRA', category: 'Airline', icon: 'wing', font: 'condensed', italic: true, colors: ['#ffffff', '#0b3c7a', '#38b6ff'] },
  { id: 'solvane', name: 'solvane', category: 'Solar energy', icon: 'sun', font: 'rounded', italic: false, colors: ['#111111', '#ffb000', '#ff5a1f'] },
  { id: 'ironvale', name: 'IRONVALE', category: 'Private bank', icon: 'shield', font: 'serif', italic: false, colors: ['#1b1b1f', '#e7e9ee', '#9b1c2c'] },
  { id: 'fizztron', name: 'fizztron', category: 'Soda', icon: 'bubbles', font: 'rounded', italic: true, colors: ['#ff4fa3', '#ffffff', '#b6ff3b'] },
  { id: 'meridyn', name: 'MERIDYN', category: 'Cloud computing', icon: 'hex', font: 'wide', italic: false, colors: ['#f7f7fb', '#111827', '#7c3aed'] },
  { id: 'luxora', name: 'Luxora', category: 'Hotels & resorts', icon: 'diamond', font: 'serif', italic: true, colors: ['#0a0a0a', '#e8d29b', '#c8a046'] },
  { id: 'vertexa', name: 'VERTEXA', category: 'Freight & logistics', icon: 'peak', font: 'condensed', italic: false, colors: ['#ff7a00', '#ffffff', '#1a1a1a'] },
  { id: 'cinderwave', name: 'cinderwave', category: 'Streaming', icon: 'play', font: 'rounded', italic: false, colors: ['#e11d48', '#ffffff', '#111111'] },
];

export function getBrand(id: string): Brand {
  return BRANDS.find((b) => b.id === id) ?? BRANDS[0];
}
