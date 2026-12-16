import React from 'react';
import { createRandom } from '../seasonal/artwork';
import './Snowfall.css';

interface Flake {
  kind: 'tiny' | 'small' | 'crystal';
  style: React.CSSProperties;
}

const createFlakes = (count: number, seed: number, withCrystals: boolean): Flake[] => {
  const random = createRandom(seed);
  const between = (min: number, max: number) => min + random() * (max - min);
  return Array.from({ length: count }, (_, i) => {
    const kind = withCrystals && i % 8 === 7 ? 'crystal' : i % 5 === 4 ? 'small' : 'tiny';
    const size = kind === 'crystal' ? between(12, 18) : kind === 'small' ? between(5, 7) : between(2.6, 4.2);
    // Larger flakes read as closer, so they fall a little faster.
    const duration = kind === 'crystal' ? between(13, 18) : kind === 'small' ? between(15, 21) : between(18, 30);
    return {
      kind,
      style: {
        // One flake per column, jittered, so the snow never bunches up.
        left: `${(((i * 7) % count) + random()) * (100 / count)}%`,
        width: `${size.toFixed(1)}px`,
        height: `${size.toFixed(1)}px`,
        opacity: between(kind === 'tiny' ? 0.6 : 0.7, 0.95).toFixed(2),
        animationDuration: `${duration.toFixed(1)}s`,
        // Negative delay: snow is already falling everywhere on the first frame.
        animationDelay: `${(-random() * duration).toFixed(1)}s`,
        '--sway': `${(between(10, 34) * (random() < 0.5 ? -1 : 1)).toFixed(0)}px`,
        '--rest': `${between(4, 92).toFixed(0)}vh`,
      } as React.CSSProperties,
    };
  });
};

// Built once per page load, not per render. 32 + 6 = 38 flakes in total.
const FLAKES = {
  page: createFlakes(32, 2412, true),
  header: createFlakes(6, 77, false),
};

/** Falling snow. `header` is a short extra layer, because the header's own background hides the page's. */
export const Snowfall: React.FC<{ area?: keyof typeof FLAKES }> = React.memo(({ area = 'page' }) => (
  <div className={`xmas-snowfall xmas-snowfall--${area}`} aria-hidden="true">
    {FLAKES[area].map((flake, i) => (
      <span key={i} className={`xmas-flake xmas-flake--${flake.kind}`} style={flake.style} />
    ))}
  </div>
));
