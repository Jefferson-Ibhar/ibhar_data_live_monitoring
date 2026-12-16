import React from 'react';
import { createRandom, type Point } from '../seasonal/artwork';
import { GoldenParticles } from './GoldenParticles';
import { NewYearBottomDecor } from './NewYearBottomDecor';
import { NewYearLights } from './NewYearLights';
import './NewYearTheme.css';

const STARS: Point[] = (() => {
  const random = createRandom(101);
  return Array.from({ length: 22 }, (): Point => [random() * 100, random() * 100]);
})();

/**
 * Page-level New Year decorations: night sky, gold dust and the celebration scene. Purely visual:
 * reads no hospital data and is memoised so live data updates never re-render it.
 *
 * The garland and party hat (NewYearHeaderDecor) are mounted by Header, because they have to sit
 * between the header's background and its controls.
 */
export const NewYearTheme: React.FC<{ year: number }> = React.memo(({ year }) => (
  <>
    <div className="ny-sky" aria-hidden="true">
      <NewYearLights variant="star" points={STARS} size="9px" groups={4} />
    </div>
    <NewYearBottomDecor year={year} />
    <GoldenParticles />
  </>
));
