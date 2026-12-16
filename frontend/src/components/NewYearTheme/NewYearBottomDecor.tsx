import React, { useLayoutEffect, useRef, type RefObject } from 'react';
import { createRandom } from '../seasonal/artwork';
import { GiftBox, type GiftColors } from '../seasonal/GiftBox';
import { Ornament, OrnamentDefs } from '../seasonal/Ornament';
import { useFreeSpaceFit } from '../seasonal/useFreeSpaceFit';
import { Fireworks } from './Fireworks';
import { StarFacets } from './NewYearHeaderDecor';
import './NewYearBottomDecor.css';

const GIFTS = {
  gold: { left: '#f6cf66', mid: '#b98220', right: '#7a500d', top: '#ffedb0', ribbon: '#fff8e6', shade: '#c9ad74' },
  navy: { left: '#2c4684', mid: '#152450', right: '#0b1431', top: '#4a69b0', ribbon: '#f0c45a', shade: '#a5741b' },
  champagne: { left: '#f7e8c8', mid: '#c9ab78', right: '#8d7145', top: '#fffaf0', ribbon: '#d9a038', shade: '#8f6114' },
} satisfies Record<string, GiftColors>;

const TILE_WIDTH = 1600;
const TILE_HEIGHT = 200;

/**
 * City skyline as a repeating background image: buildings keep their proportions on every screen
 * width, and the whole city costs a single element.
 */
const SKYLINE = (() => {
  const random = createRandom(2027);
  const between = (min: number, max: number) => min + random() * (max - min);
  let windows = '';
  let rim = '';

  const row = (minHeight: number, maxHeight: number, lit: boolean) => {
    let d = `M0 ${TILE_HEIGHT}`;
    let x = 0;
    while (x < TILE_WIDTH) {
      const w = Math.round(TILE_WIDTH - x < 70 ? TILE_WIDTH - x : between(26, 62));
      // Taller towards two clusters, so the city has a shape.
      const cluster = 0.55 + 0.45 * Math.sin((x / TILE_WIDTH) * Math.PI * 4 - 0.6);
      const h = Math.round(minHeight + (maxHeight - minHeight) * cluster * between(0.55, 1));
      const y = TILE_HEIGHT - h;
      const style = random();
      const mid = x + w / 2;
      let roof: string;
      if (style < 0.2) roof = `V${y + 14}L${mid} ${y}V${y - 18}h1.5V${y}L${x + w} ${y + 14}`; // spire
      else if (style < 0.4) roof = `V${y + 16}H${x + w * 0.18}V${y + 7}H${x + w * 0.34}V${y}H${x + w * 0.66}V${y + 7}H${x + w * 0.82}V${y + 16}H${x + w}`; // stepped
      else if (style < 0.52) roof = `V${y + 12}Q${mid} ${y - 12} ${x + w} ${y + 12}`; // dome
      else roof = `V${y}H${x + w}`;
      d += `H${x}${roof}V${TILE_HEIGHT}`;
      rim += lit ? `M${x} ${TILE_HEIGHT}${roof}` : '';
      if (lit) {
        for (let wy = y + 22; wy < TILE_HEIGHT - 12; wy += 9) {
          for (let wx = x + 6; wx < x + w - 6; wx += 7) if (random() < 0.34) windows += `M${wx} ${wy}h2.6v4h-2.6z`;
        }
      }
      x += w;
    }
    return `${d}Z`;
  };

  const far = row(60, 168, false);
  const near = row(34, 128, true);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${TILE_WIDTH} ${TILE_HEIGHT}"><defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9a7636"/><stop offset="1" stop-color="#3a3350"/></linearGradient><linearGradient id="n" x1="0" y1="0" x2="0" y2="1"><stop offset=".2" stop-color="#5d4722"/><stop offset="1" stop-color="#131a38"/></linearGradient></defs><path d="${far}" fill="url(#f)" opacity=".5"/><path d="${near}" fill="url(#n)"/><path d="${rim}" fill="none" stroke="#e3b24e" stroke-width="1" opacity=".75"/><path d="${windows}" fill="#ffd982" opacity=".85"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
})();

/** Positioned and timed in NewYearBottomDecor.css (.ny-sparkle:nth-child). */
const SPARKLES = Array.from({ length: 8 });

const StandingStar: React.FC<{ className: string }> = ({ className }) => (
  <svg className={`ny-prop ny-star ${className}`} viewBox="-52 -54 104 104">
    <ellipse cx="2" cy="42" rx="34" ry="5" fill="#000" opacity=".35" />
    <StarFacets />
  </svg>
);

const Baubles: React.FC<{ side: 'left' | 'right' }> = ({ side }) => (
  <svg className={`ny-prop ny-baubles ny-baubles--${side}`} viewBox="0 0 120 62">
    <defs>
      <OrnamentDefs prefix={`ny-baubles-${side}`} />
    </defs>
    <ellipse cx="60" cy="56" rx="54" ry="5" fill="#000" opacity=".35" />
    <Ornament prefix={`ny-baubles-${side}`} x={60} y={34} r={21} color="champagne" />
    <Ornament prefix={`ny-baubles-${side}`} x={26} y={42} r={14} color="gold" />
    <Ornament prefix={`ny-baubles-${side}`} x={93} y={44} r={12} color="silver" />
  </svg>
);

/** Heading of the card the greeting stands under, when the page has one. */
const ANCHOR_HEADING = 'critical attention';

/**
 * Centres the greeting under the Critical Attention card, and lifts it above the gifts when they
 * would overlap. Pages without that card keep the position from the stylesheet. Runs at most once
 * per frame, and only when the page or the window changes.
 */
const useGreetingPlacement = (scene: RefObject<HTMLDivElement | null>, greeting: RefObject<HTMLDivElement | null>) => {
  useLayoutEffect(() => {
    const root = scene.current;
    const text = greeting.current;
    const main = root?.parentElement?.querySelector('main');
    if (!root || !text || !main) return;

    let frame = 0;
    const place = () => {
      frame = 0;
      const heading = Array.from(main.querySelectorAll('h2')).find(
        (h) => h.textContent?.trim().toLowerCase() === ANCHOR_HEADING,
      );
      const card = heading?.closest('.rounded-2xl');
      const box = root.getBoundingClientRect();
      if (!card || !box.width) {
        text.style.removeProperty('left');
        text.removeAttribute('data-raised');
        return;
      }
      const { left, right } = card.getBoundingClientRect();
      const half = text.offsetWidth / 2;
      const centre = Math.min(Math.max((left + right) / 2 - box.left, half), box.width - half);
      text.style.left = `${Math.round(centre)}px`;

      const textLeft = box.left + centre - half;
      const textRight = box.left + centre + half;
      const overlapsGift = Array.from(root.querySelectorAll('.ny-gift')).some((gift) => {
        const g = gift.getBoundingClientRect();
        return g.width > 0 && g.right > textLeft && g.left < textRight;
      });
      text.toggleAttribute('data-raised', overlapsGift);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(place);
    };

    place();
    const sizes = new ResizeObserver(schedule);
    sizes.observe(root);
    sizes.observe(main);
    const content = new MutationObserver(schedule);
    content.observe(main, { childList: true, subtree: true });
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      content.disconnect();
      window.removeEventListener('resize', schedule);
    };
  }, [scene, greeting]);
};

/** Celebration scene along the bottom edge of the dashboard. */
export const NewYearBottomDecor: React.FC<{ year: number }> = React.memo(({ year }) => {
  const ref = useRef<HTMLDivElement>(null);
  const greetingRef = useRef<HTMLDivElement>(null);
  useFreeSpaceFit(ref);
  useGreetingPlacement(ref, greetingRef);
  const greeting = `HAPPY NEW YEAR ${year}`;

  return (
    <div ref={ref} className="ny-bottom" aria-hidden="true">
      <Fireworks />
      <div className="ny-skyline" style={{ backgroundImage: SKYLINE }} />
      <div className="ny-floor" />
      <div ref={greetingRef} className="ny-greeting">
        <div className="ny-greeting__halo" />
        <span className="ny-greeting__text" data-text={greeting}>
          {greeting}
        </span>
        {SPARKLES.map((_, i) => (
          <span key={i} className="ny-sparkle" />
        ))}
      </div>
      <GiftBox id="ny-gift-l1" className="ny-prop ny-gift ny-gift--l1" colors={GIFTS.gold} shadow="#000" />
      <GiftBox id="ny-gift-l2" className="ny-prop ny-gift ny-gift--l2" colors={GIFTS.navy} shadow="#000" />
      <GiftBox id="ny-gift-l3" className="ny-prop ny-gift ny-gift--l3" colors={GIFTS.champagne} shadow="#000" />
      <GiftBox id="ny-gift-r1" className="ny-prop ny-gift ny-gift--r1" colors={GIFTS.gold} shadow="#000" />
      <GiftBox id="ny-gift-r2" className="ny-prop ny-gift ny-gift--r2" colors={GIFTS.champagne} shadow="#000" />
      <GiftBox id="ny-gift-r3" className="ny-prop ny-gift ny-gift--r3" colors={GIFTS.navy} shadow="#000" />
      <StandingStar className="ny-star--left" />
      <StandingStar className="ny-star--right" />
      <Baubles side="left" />
      <Baubles side="right" />
    </div>
  );
});
