import React from 'react';
import { createRandom } from '../seasonal/artwork';
import './GoldenParticles.css';

const PARTICLE_COUNT = 30;

// Built once per page load, not per render.
const PARTICLES: React.CSSProperties[] = (() => {
  const random = createRandom(3112);
  const between = (min: number, max: number) => min + random() * (max - min);
  return Array.from({ length: PARTICLE_COUNT }, (_, i) => {
    const size = i % 6 === 5 ? between(6, 8.5) : between(3, 5.5);
    const duration = between(34, 62);
    return {
      // One particle per column, jittered, so they never bunch up.
      left: `${(((i * 7) % PARTICLE_COUNT) + random()) * (100 / PARTICLE_COUNT)}%`,
      width: `${size.toFixed(1)}px`,
      height: `${size.toFixed(1)}px`,
      opacity: between(0.55, 0.95).toFixed(2),
      animationDuration: `${duration.toFixed(1)}s`,
      // Negative delay: particles are already spread out on the first frame.
      animationDelay: `${(-random() * duration).toFixed(1)}s`,
      '--drift': `${(between(14, 46) * (random() < 0.5 ? -1 : 1)).toFixed(0)}px`,
      '--rest': `${between(6, 94).toFixed(0)}vh`,
    } as React.CSSProperties;
  });
})();

/** Gold dust rising slowly behind the dashboard, with two soft glows that come and go. */
export const GoldenParticles: React.FC = React.memo(() => (
  <div className="ny-particles" aria-hidden="true">
    <div className="ny-glow ny-glow--left" />
    <div className="ny-glow ny-glow--right" />
    {PARTICLES.map((style, i) => (
      <span key={i} className="ny-particle" style={style} />
    ))}
  </div>
));
