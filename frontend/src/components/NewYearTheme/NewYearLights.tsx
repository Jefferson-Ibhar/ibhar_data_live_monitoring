import React from 'react';
import type { Point } from '../seasonal/artwork';
import './NewYearLights.css';

interface NewYearLightsProps {
  /** Positions as percentages of the parent box. */
  points: Point[];
  /** Any CSS length. */
  size: string;
  /** Lights glow in this many independent groups: one compositor layer per group, not per bulb. */
  groups?: number;
  variant?: 'fairy' | 'star';
}

/** Champagne-gold points of light. Only opacity is animated, so the browser never repaints them. */
export const NewYearLights: React.FC<NewYearLightsProps> = React.memo(
  ({ points, size, groups = 4, variant = 'fairy' }) => (
    <div className={`ny-lights ny-lights--${variant}`} style={{ '--light-size': size } as React.CSSProperties}>
      {Array.from({ length: groups }, (_, group) => (
        <div
          key={group}
          className="ny-lights__group"
          style={{ animationDuration: `${3.7 + group * 1.3}s`, animationDelay: `${-group * 1.9}s` }}
        >
          {points
            .filter((_, i) => (i * 3 + (i >> 2)) % groups === group)
            .map(([x, y]) => (
              <span key={`${x}-${y}`} className="ny-light" style={{ left: `${x}%`, top: `${y}%` }} />
            ))}
        </div>
      ))}
    </div>
  ),
);
