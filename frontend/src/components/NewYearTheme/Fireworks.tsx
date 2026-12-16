import React from 'react';
import { createRandom } from '../seasonal/artwork';
import './Fireworks.css';

const COLORS = { gold: '#f5c451', champagne: '#f7e3b5', silver: '#dfe7f2' } as const;

interface Firework {
  side: 'left' | 'right';
  /** Distance from the corner and height of the burst, as fractions of the scene height. */
  x: number;
  y: number;
  size: number;
  colors: [outer: keyof typeof COLORS, inner: keyof typeof COLORS];
  delay: number;
}

/** Every rocket repeats after this long and is visible for about three seconds of it. */
const CYCLE_SECONDS = 30;

const FIREWORKS: Firework[] = [
  { side: 'left', x: 0.42, y: 0.72, size: 0.5, colors: ['gold', 'silver'], delay: 1 },
  { side: 'right', x: 0.5, y: 0.74, size: 0.46, colors: ['champagne', 'gold'], delay: 5.5 },
  { side: 'right', x: 1.12, y: 0.68, size: 0.38, colors: ['gold', 'champagne'], delay: 7.2 },
  { side: 'left', x: 1.05, y: 0.75, size: 0.44, colors: ['champagne', 'gold'], delay: 14 },
  { side: 'right', x: 0.3, y: 0.7, size: 0.42, colors: ['silver', 'gold'], delay: 20.5 },
  { side: 'left', x: 0.7, y: 0.69, size: 0.36, colors: ['gold', 'champagne'], delay: 22.3 },
];

interface Ring {
  trails: string;
  sparks: string;
}

/** A shell of sparks with tapering trails, drawn once and animated as a single layer. */
const createRing = (count: number, reach: number, seed: number): Ring => {
  const random = createRandom(seed);
  const ring: Ring = { trails: '', sparks: '' };
  for (let i = 0; i < count; i++) {
    const angle = ((i + random() * 0.5) / count) * Math.PI * 2;
    const r = reach * (0.8 + random() * 0.2);
    const at = (d: number, turn = 0) => `${(Math.cos(angle + turn) * d).toFixed(1)} ${(Math.sin(angle + turn) * d).toFixed(1)}`;
    ring.trails += `M${at(r * 0.42)}L${at(r, 0.016)}L${at(r, -0.016)}Z`;
    ring.sparks += `M${at(r)}h.1`;
  }
  return ring;
};

const OUTER = createRing(20, 94, 7);
const INNER = createRing(13, 56, 19);

const Burst: React.FC<{ ring: Ring; color: string; className: string; spark: number }> = ({ ring, color, className, spark }) => (
  <svg className={`ny-burst ${className}`} viewBox="-100 -100 200 200">
    <path d={ring.trails} fill={color} opacity=".55" />
    <path d={ring.sparks} stroke={color} strokeWidth={spark} strokeLinecap="round" />
    <path d={ring.sparks} stroke="#fff" strokeWidth={spark * 0.45} strokeLinecap="round" />
  </svg>
);

/** Occasional small fireworks above the bottom corners. CSS only; must be placed in the bottom scene. */
export const Fireworks: React.FC = React.memo(() => (
  <div className="ny-fireworks" aria-hidden="true" style={{ '--cycle': `${CYCLE_SECONDS}s` } as React.CSSProperties}>
    {FIREWORKS.map(({ side, x, y, size, colors: [outer, inner], delay }) => (
      <div
        key={delay}
        className={`ny-firework ny-firework--${side}`}
        style={{ '--x': x, '--y': y, '--size': size, '--delay': `${delay}s` } as React.CSSProperties}
      >
        <span className="ny-rocket" />
        <span className="ny-flash" />
        <Burst ring={OUTER} color={COLORS[outer]} className="ny-burst--outer" spark={4.6} />
        <Burst ring={INNER} color={COLORS[inner]} className="ny-burst--inner" spark={4} />
      </div>
    ))}
  </div>
));
