/** Deterministic helpers for the generated parts of the artwork (pine needles, light positions). */

export type Point = [x: number, y: number];

/** Small seeded generator: the decorations look random but are identical on every screen and render. */
export const createRandom = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const f = (n: number) => n.toFixed(1);
const stroke = (x: number, y: number, dx: number, dy: number) => `M${f(x)} ${f(y)}l${f(dx)} ${f(dy)}`;

export interface NeedlePaths {
  dark: string;
  mid: string;
  light: string;
  snow: string;
}

/** Catmull-Rom interpolation through the given points. */
export const pointOnCurve = (points: Point[], t: number): Point => {
  const scaled = Math.min(Math.max(t, 0), 0.9999) * (points.length - 1);
  const i = Math.floor(scaled);
  const u = scaled - i;
  const at = (k: number) => points[Math.min(Math.max(k, 0), points.length - 1)];
  const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
  const mix = (a: number, b: number, c: number, d: number) =>
    0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u * u * u);
  return [mix(p0[0], p1[0], p2[0], p3[0]), mix(p0[1], p1[1], p2[1], p3[1])];
};

/** Pine garland: needles fanned around a curve, grouped into a few paths to keep the DOM small. */
export const garlandNeedles = (points: Point[], count: number, length: number, seed: number): NeedlePaths => {
  const random = createRandom(seed);
  const out: NeedlePaths = { dark: '', mid: '', light: '', snow: '' };
  for (let i = 0; i < count; i++) {
    const t = i / count;
    const [x, y] = pointOnCurve(points, t);
    const [nx, ny] = pointOnCurve(points, t + 0.01);
    const side = random() < 0.5 ? -1 : 1;
    const angle = Math.atan2(ny - y, nx - x) + side * (0.45 + random() * 0.85);
    const l = length * (0.55 + random() * 0.45);
    const d = stroke(x, y + (random() - 0.5) * 2, Math.cos(angle) * l, Math.sin(angle) * l);
    const pick = random();
    if (pick < 0.42) out.dark += d;
    else if (pick < 0.78) out.mid += d;
    else if (pick < 0.95) out.light += d;
    else out.snow += stroke(x, y - 1.5, Math.cos(angle) * l * 0.5, Math.sin(angle) * l * 0.35);
  }
  return out;
};

export interface TreeTier extends NeedlePaths {
  body: string;
}

/** Tiers of a snow-covered fir in a 160x240 box, ordered bottom to top so upper tiers overlap. */
export const treeTiers = (seed: number): TreeTier[] => {
  const random = createRandom(seed);
  const tierCount = 7;
  return Array.from({ length: tierCount }, (_, index) => {
    const k = (tierCount - 1 - index) / (tierCount - 1); // 1 = bottom tier
    const top = 18 + k * 128;
    const bottom = top + 34 + k * 30;
    const half = 17 + k * 52;
    const edgeY = (u: number) => bottom - Math.abs(u) ** 1.7 * (9 + k * 7);
    const tier: TreeTier = {
      body: `M80 ${f(top)}Q${f(80 + half * 0.35)} ${f(top + 18)} ${f(80 + half * 0.9)} ${f(edgeY(1))}Q80 ${f(bottom + 7)} ${f(80 - half * 0.9)} ${f(edgeY(1))}Q${f(80 - half * 0.35)} ${f(top + 18)} 80 ${f(top)}Z`,
      dark: '', mid: '', light: '', snow: '',
    };
    const needles = Math.round(70 + k * 210);
    for (let i = 0; i < needles; i++) {
      const u = random() * 2 - 1;
      const v = 0.22 + Math.sqrt(random()) * 0.78;
      const x = 80 + u * half * v * 0.94;
      const y = top + (edgeY(u) - top) * v;
      const l = 4.5 + random() * 4.5;
      const angle = Math.PI / 2 - u * 0.95 + (random() - 0.5) * 0.7;
      const d = stroke(x, y, Math.cos(angle) * l, Math.sin(angle) * l * 0.85);
      const lit = random() - u * 0.28;
      if (lit < 0.4) tier.dark += d;
      else if (lit < 0.85) tier.mid += d;
      else tier.light += d;
    }
    // Snow rests in clumps on the outer ends of the branches.
    const clumps = Math.round(5 + k * 9);
    for (let i = 0; i < clumps; i++) {
      const u = -0.92 + (1.84 * (i + random() * 0.6)) / clumps;
      const v = 0.74 + random() * 0.18;
      const x = 80 + u * half * v;
      const y = top + (edgeY(u) - top) * v;
      const w = 3 + random() * (4 + k * 5);
      tier.snow += `M${f(x - w / 2)} ${f(y - u * w * 0.12)}q${f(w / 2)} ${f(-1.5 - random() * 1.5)} ${f(w)} ${f(u * w * 0.4)}`;
    }
    return tier;
  });
};
