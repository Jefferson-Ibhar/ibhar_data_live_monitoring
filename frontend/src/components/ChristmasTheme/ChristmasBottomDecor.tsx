import React, { useRef } from 'react';
import { createRandom, treeTiers, type Point } from '../seasonal/artwork';
import { GiftBox, type GiftColors } from '../seasonal/GiftBox';
import { Ornament, OrnamentDefs } from '../seasonal/Ornament';
import { useFreeSpaceFit } from '../seasonal/useFreeSpaceFit';
import { ChristmasLights } from './ChristmasLights';
import { SleighAnimation } from './SleighAnimation';
import './ChristmasBottomDecor.css';

const TIERS = treeTiers(31);

const TREE_ORNAMENTS: [x: number, y: number, r: number, color: 'red' | 'gold'][] = [
  [72, 60, 3.6, 'red'], [92, 79, 4, 'gold'], [64, 92, 4.2, 'gold'], [85, 109, 4.6, 'red'], [52, 124, 4.6, 'red'],
  [108, 130, 4.8, 'gold'], [76, 143, 5, 'gold'], [42, 160, 5, 'gold'], [100, 163, 5.2, 'red'], [66, 178, 5.4, 'red'],
  [122, 184, 5.2, 'red'], [34, 194, 5.2, 'red'], [92, 197, 5.4, 'gold'],
];

const TREE_LIGHTS: Point[] = [
  [80, 48], [88, 66], [70, 76], [78, 94], [98, 100], [56, 108], [72, 124], [92, 138], [116, 148], [58, 148],
  [42, 142], [84, 162], [110, 176], [50, 176], [26, 184], [80, 190], [134, 196], [108, 202], [50, 202],
].map(([x, y]) => [(x / 160) * 100, (y / 240) * 100]);

const TreeArtwork: React.FC = () => (
  <>
    <path d="M72 200h16l3 30H69Z" fill="url(#xmas-trunk)" />
    {TIERS.map((tier, i) => (
      <g key={i} fill="none" strokeLinecap="round">
        <path d={tier.body} fill="#000" opacity=".3" transform="translate(0 5)" />
        <path d={tier.body} fill="url(#xmas-fir)" />
        <path d={tier.dark} stroke="#0a3322" strokeWidth="1.8" />
        <path d={tier.mid} stroke="#17593a" strokeWidth="1.5" />
        <path d={tier.light} stroke="#3f8a5b" strokeWidth="1.2" />
        <path d={tier.snow} stroke="#a9c3e0" strokeWidth="4.6" />
        <path d={tier.snow} stroke="#fff" strokeWidth="3.4" transform="translate(-.4 -.9)" />
      </g>
    ))}
  </>
);

const Tree: React.FC<{ className: string; detailed?: boolean }> = ({ className, detailed }) => (
  <div className={`xmas-prop xmas-tree ${className}`}>
    <svg viewBox="0 0 160 240">
      <ellipse cx="84" cy="229" rx="56" ry="6" fill="#33507a" opacity=".35" />
      <use href="#xmas-tree-art" width="160" height="240" />
      {detailed && (
        <>
          {TREE_ORNAMENTS.map(([x, y, r, color]) => (
            <Ornament key={`${x}-${y}`} prefix="xmas-scene" x={x} y={y} r={r} color={color} />
          ))}
          <path
            d="m80 4 4.4 9.6 10.6 1.2-7.8 7.2 2.1 10.4L80 27.2l-9.3 5.2 2.1-10.4-7.8-7.2 10.6-1.2Z"
            fill="url(#xmas-star)"
            stroke="#fff3c4"
            strokeWidth=".6"
          />
        </>
      )}
    </svg>
    {detailed && (
      <ChristmasLights variant="tree" points={TREE_LIGHTS} size="max(2px, calc(var(--scene-h) * 0.014))" groups={3} />
    )}
  </div>
);

const GIFTS = {
  red: { left: '#d8232f', mid: '#8f0e1a', right: '#5e0711', top: '#f2575c', ribbon: '#eec058', shade: '#a87418' },
  gold: { left: '#f0c453', mid: '#b57d1c', right: '#7d520e', top: '#ffe9a3', ribbon: '#b3121f', shade: '#6f0812' },
  green: { left: '#1f7a4c', mid: '#0d4a2c', right: '#072c1a', top: '#3fa06c', ribbon: '#eec058', shade: '#a87418' },
} satisfies Record<string, GiftColors>;

const Snowman: React.FC = () => (
  <svg className="xmas-prop xmas-snowman" viewBox="0 0 220 280">
    <ellipse cx="116" cy="264" rx="84" ry="11" fill="#33507a" opacity=".4" />
    {/* Arms */}
    <path
      d="M66 138C46 128 32 112 18 100M36 114 34 96M28 108 12 112M154 138c20-8 34-22 46-38M184 118h18M192 108l-2-16"
      fill="none" stroke="#4b2f1b" strokeWidth="5" strokeLinecap="round"
    />
    <path d="M64 135C46 125 33 110 20 99M156 135c18-7 31-20 42-34" fill="none" stroke="#8a613c" strokeWidth="1.6" />
    {/* Body, with soft contact shadows between the snowballs */}
    <circle cx="110" cy="204" r="64" fill="url(#xmas-snowball)" />
    <circle cx="110" cy="204" r="63" fill="#fff" filter="url(#xmas-snow-grain)" opacity=".5" />
    <ellipse cx="110" cy="164" rx="42" ry="13" fill="#6d88b0" opacity=".45" filter="url(#xmas-soft)" />
    <circle cx="110" cy="130" r="47" fill="url(#xmas-snowball)" />
    <ellipse cx="110" cy="102" rx="30" ry="10" fill="#6d88b0" opacity=".42" filter="url(#xmas-soft)" />
    <circle cx="110" cy="72" r="35" fill="url(#xmas-snowball)" />
    {/* Scarf */}
    <path d="M128 106c10 12 14 34 10 60l-20 2c2-22 0-42-8-58Z" fill="url(#xmas-scarf)" />
    <path d="m121 126 16-3M122 138l17-2M121 150l18-1" stroke="#f3d48a" strokeWidth="3" />
    <path d="M119 168v8M124 168v8M129 167v8M134 167v8" stroke="#8c0d18" strokeWidth="2.4" strokeLinecap="round" />
    <path d="M78 92c16 12 48 12 64 0 5 5 5 13 0 18-18 13-46 13-64 0-5-5-5-13 0-18Z" fill="url(#xmas-scarf)" />
    <path d="M84 98c14 8 38 8 52 0" fill="none" stroke="#ff8d88" strokeWidth="2" strokeLinecap="round" opacity=".6" />
    {/* Coal */}
    <g fill="#15181f">
      <circle cx="97" cy="66" r="4.2" />
      <circle cx="122" cy="66" r="4.2" />
      <path
        d="M93 81h.1M99 86.500h.1M107 89h.1M115 88h.1M122 83.500h.1"
        stroke="#15181f" strokeWidth="3.8" strokeLinecap="round"
      />
      <circle cx="106" cy="128" r="4" />
      <circle cx="107" cy="146" r="4" />
      <circle cx="108" cy="192" r="4.6" />
    </g>
    <path d="M95.6 64.500h.1M120.6 64.500h.1M104.8 126.500h.1M105.8 144.500h.1M106.5 190.500h.1" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" opacity=".85" />
    <path d="M108 71c12-1 26 3 38 9-13 2-27 2-37-1-4-2-4-7-1-8Z" fill="url(#xmas-carrot)" />
    {/* Top hat with holly */}
    <g transform="rotate(-7 110 44)">
      <ellipse cx="110" cy="48" rx="33" ry="5" fill="#5c779f" opacity=".5" filter="url(#xmas-soft)" />
      <path d="M86 4h48l-3 38H89Z" fill="url(#xmas-tophat)" />
      <ellipse cx="110" cy="4.5" rx="24" ry="4.5" fill="#3a4152" />
      <path d="M88.2 29h43.600l-1 12H89.200Z" fill="#b3121f" />
      <ellipse cx="110" cy="42" rx="39" ry="6.5" fill="url(#xmas-tophat)" />
      <path d="M72 41c14 4 60 5 76 0" fill="none" stroke="#7b859b" strokeWidth="1.2" opacity=".8" />
      <path d="M90 33c-6-8-14-7-16-4 3 1 2 3 1 5 4-1 5 1 7 3 3-2 6-2 8-4ZM91 33c-1-9 5-14 9-13-1 2 1 3 3 4-3 2-2 4-2 6-4 0-7 1-10 3Z" fill="#1f7a48" />
      <circle cx="89" cy="33" r="2.6" fill="#e02431" />
      <circle cx="93.5" cy="35" r="2.6" fill="#c3141f" />
    </g>
  </svg>
);

const SPARKLES = (() => {
  const random = createRandom(404);
  return Array.from({ length: 90 }, () => `M${(random() * 1840).toFixed(0)} ${(58 + random() * 60).toFixed(0)}h.1`).join('');
})();

/** The back hills sit behind the sleigh; the front hills hide its runners in the snow. */
const BackHills: React.FC = () => (
  <svg className="xmas-hills xmas-hills--back" viewBox="0 0 1840 120" preserveAspectRatio="none">
    <path d="M0 52C150 12 330 8 520 40s330 34 520 2 330-34 500-8 220 24 300 4v82H0Z" fill="url(#xmas-hill-far)" />
    <path d="M0 74c220-34 420-30 640-6s430 22 640-8 400-18 560 4v56H0Z" fill="url(#xmas-hill-mid)" />
  </svg>
);

const FrontHills: React.FC = () => (
  <svg className="xmas-hills xmas-hills--front" viewBox="0 0 1840 120" preserveAspectRatio="none">
    <path d="M0 34c140-26 300-20 470 12s360 40 560 18 330-38 490-26 220 20 320-2v84H0Z" fill="url(#xmas-hill-near)" />
    <path
      d="M300 62c170 20 340 34 560 22M1180 66c150-22 330-18 500 2M60 78c120-12 220-6 330 10"
      fill="none" stroke="#9db7d8" strokeWidth="9" strokeLinecap="round" opacity=".35" filter="url(#xmas-soft)"
    />
    <path d="M0 35c140-26 300-20 470 12s360 40 560 18 330-38 490-26 220 20 320-2" fill="none" stroke="#fff" strokeWidth="2.5" opacity=".9" />
    <path d={SPARKLES} stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
  </svg>
);

const Stops: React.FC<{ colors: [offset: number, color: string][] }> = ({ colors }) =>
  colors.map(([offset, color]) => <stop key={offset} offset={offset} stopColor={color} />);

const SceneDefs: React.FC = () => (
  <svg className="xmas-defs" width="0" height="0">
    <defs>
      <OrnamentDefs prefix="xmas-scene" />
      <symbol id="xmas-tree-art" viewBox="0 0 160 240">
        <TreeArtwork />
      </symbol>
      <linearGradient id="xmas-fir" x1="0" y1="0" x2="1" y2=".5">
        <Stops colors={[[0, '#1a5c3c'], [0.5, '#0e4029'], [1, '#062416']]} />
      </linearGradient>
      <linearGradient id="xmas-trunk">
        <Stops colors={[[0, '#6b4527'], [1, '#2c1a0d']]} />
      </linearGradient>
      <radialGradient id="xmas-star" cx="42%" cy="38%" r="65%">
        <Stops colors={[[0, '#fffbe0'], [0.5, '#ffd25e'], [1, '#c8861a']]} />
      </radialGradient>
      <radialGradient id="xmas-snowball" cx="36%" cy="28%" r="80%">
        <Stops colors={[[0, '#ffffff'], [0.42, '#f1f6fc'], [0.74, '#c4d4e9'], [1, '#7f99bf']]} />
      </radialGradient>
      <linearGradient id="xmas-scarf" x1="0" y1="0" x2="0" y2="1">
        <Stops colors={[[0, '#e5303a'], [0.5, '#bd1420'], [1, '#74091a']]} />
      </linearGradient>
      <linearGradient id="xmas-carrot" x1="0" y1="0" x2="0" y2="1">
        <Stops colors={[[0, '#ffb35c'], [0.5, '#f07a1c'], [1, '#a8460a']]} />
      </linearGradient>
      <linearGradient id="xmas-tophat">
        <Stops colors={[[0, '#1b2029'], [0.3, '#4d566a'], [0.55, '#232935'], [1, '#0b0e14']]} />
      </linearGradient>
      <linearGradient id="xmas-hill-far" x1="0" y1="0" x2="0" y2="1">
        <Stops colors={[[0, '#6f8fb9'], [1, '#3b5680']]} />
      </linearGradient>
      <linearGradient id="xmas-hill-mid" x1="0" y1="0" x2="0" y2="1">
        <Stops colors={[[0, '#c3d5eb'], [1, '#7f9cc4']]} />
      </linearGradient>
      <linearGradient id="xmas-hill-near" x1="0" y1="0" x2="0" y2="1">
        <Stops colors={[[0, '#ffffff'], [0.4, '#e6eff9'], [1, '#a9c0de']]} />
      </linearGradient>
      <filter id="xmas-soft" x="-30%" y="-60%" width="160%" height="220%">
        <feGaussianBlur stdDeviation="4" />
      </filter>
      <filter id="xmas-snow-grain">
        <feTurbulence type="fractalNoise" baseFrequency=".55" numOctaves="2" seed="4" />
        <feColorMatrix values="0 0 0 0 .42  0 0 0 0 .54  0 0 0 0 .72  0 0 0 1.5 -.75" />
        <feComposite in2="SourceAlpha" operator="in" />
      </filter>
    </defs>
  </svg>
);

/** Winter landscape along the bottom edge of the dashboard. */
export const ChristmasBottomDecor: React.FC = React.memo(() => {
  const ref = useRef<HTMLDivElement>(null);
  useFreeSpaceFit(ref);

  return (
    <div ref={ref} className="xmas-bottom" aria-hidden="true">
      <SceneDefs />
      <BackHills />
      <Tree className="xmas-tree--far-1" />
      <Tree className="xmas-tree--far-2" />
      <Tree className="xmas-tree--far-3" />
      <Tree className="xmas-tree--far-4" />
      <SleighAnimation />
      <FrontHills />
      <Tree className="xmas-tree--left" detailed />
      <Tree className="xmas-tree--right-back" detailed />
      <Tree className="xmas-tree--right" detailed />
      <GiftBox id="xmas-gift-left-1" className="xmas-prop xmas-gift xmas-gift--left-1" colors={GIFTS.gold} />
      <GiftBox id="xmas-gift-left-2" className="xmas-prop xmas-gift xmas-gift--left-2" colors={GIFTS.red} />
      <GiftBox id="xmas-gift-right-1" className="xmas-prop xmas-gift xmas-gift--right-1" colors={GIFTS.red} />
      <GiftBox id="xmas-gift-right-2" className="xmas-prop xmas-gift xmas-gift--right-2" colors={GIFTS.green} />
      <GiftBox id="xmas-gift-right-3" className="xmas-prop xmas-gift xmas-gift--right-3" colors={GIFTS.gold} />
      <Snowman />
    </div>
  );
});
