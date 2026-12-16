import React from 'react';
import { createRandom, type Point } from '../seasonal/artwork';
import { ChristmasBottomDecor } from './ChristmasBottomDecor';
import { ChristmasLights } from './ChristmasLights';
import { Snowfall } from './Snowfall';
import './ChristmasTheme.css';

const STARS: Point[] = (() => {
  const random = createRandom(1225);
  return Array.from({ length: 26 }, (): Point => [random() * 100, random() * 100]);
})();

/**
 * Page-level Christmas decorations: winter sky, landscape and snow. Purely visual: takes no props,
 * reads no hospital data, and is memoised so live data updates never re-render it.
 *
 * The garland and Santa hat (ChristmasHeaderDecor) are mounted by Header, because they have to sit
 * between the header's background and its controls.
 */
export const ChristmasTheme: React.FC = React.memo(() => (
  <>
    <div className="xmas-sky" aria-hidden="true">
      <ChristmasLights variant="star" points={STARS} size="2px" groups={3} />
    </div>
    <ChristmasBottomDecor />
    <Snowfall />
  </>
));
