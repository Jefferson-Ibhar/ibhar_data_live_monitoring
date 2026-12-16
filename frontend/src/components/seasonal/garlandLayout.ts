import { pointOnCurve, type Point } from './artwork';

/** Garland shapes fitted to the empty parts of the dashboard header, in pixels. */
export const GARLAND_WIDTH = 480;
export const GARLAND_HEIGHT = 92;

// The garland stays above the greeting (top 18px) and only dips in the empty area after the title.
export const LEFT_CURVE: Point[] = [[-4, 10], [30, 7], [90, 5], [150, 7], [210, 4], [270, 6], [318, 8], [352, 22], [392, 33], [432, 22], [474, -6]];
// Mirrored by CSS: x = 0 is the right edge. Drops down the empty gutter beside the profile button.
export const RIGHT_TOP: Point[] = [[-4, 5], [40, 9], [85, 11], [130, 4], [180, 10], [230, 11], [280, 3], [330, 9], [380, 8], [430, -5]];
export const RIGHT_DROP: Point[] = [[8, 0], [13, 22], [11, 44], [13, 70]];

export const lightsAlong = (curve: Point[], count: number, offset = 3): Point[] =>
  Array.from({ length: count }, (_, i) => {
    const [x, y] = pointOnCurve(curve, (i + 0.5) / count);
    return [(x / GARLAND_WIDTH) * 100, ((y + (i % 2 ? offset : -offset / 2)) / GARLAND_HEIGHT) * 100];
  });
