import React from 'react';
import type { Point } from '../seasonal/artwork';
import './ChristmasLights.css';

interface ChristmasLightsProps {
  /** Positions as percentages of the parent box. */
  points: Point[];
  /** Any CSS length. */
  size: string;
  /** Lights twinkle in this many independent groups: one compositor layer per group, not per bulb. */
  groups?: number;
  variant?: 'fairy' | 'tree' | 'star';
}

/** Warm twinkling points of light. Only opacity is animated, so the browser never repaints them. */
export const ChristmasLights: React.FC<ChristmasLightsProps> = React.memo(
  ({ points, size, groups = 4, variant = 'fairy' }) => (
    <div className={`xmas-lights xmas-lights--${variant}`} style={{ '--light-size': size } as React.CSSProperties}>
      {Array.from({ length: groups }, (_, group) => (
        <div
          key={group}
          className="xmas-lights__group"
          style={{ animationDuration: `${3.1 + group * 1.3}s`, animationDelay: `${-group * 1.7}s` }}
        >
          {points
            .filter((_, i) => (i * 3 + (i >> 2)) % groups === group)
            .map(([x, y]) => (
              <span key={`${x}-${y}`} className="xmas-light" style={{ left: `${x}%`, top: `${y}%` }} />
            ))}
        </div>
      ))}
    </div>
  ),
);
