import React from 'react';
import { garlandNeedles, type Point } from '../seasonal/artwork';
import { GARLAND_HEIGHT, GARLAND_WIDTH, LEFT_CURVE, lightsAlong, RIGHT_DROP, RIGHT_TOP } from '../seasonal/garlandLayout';
import { Ornament, OrnamentDefs } from '../seasonal/Ornament';
import { ChristmasLights } from './ChristmasLights';
import { Snowfall } from './Snowfall';
import './ChristmasHeaderDecor.css';

const LEFT = { needles: [garlandNeedles(LEFT_CURVE, 820, 10, 5)], lights: lightsAlong(LEFT_CURVE, 16) };
const RIGHT = {
  needles: [garlandNeedles(RIGHT_TOP, 720, 10, 9), garlandNeedles(RIGHT_DROP, 170, 11, 12)],
  lights: [...lightsAlong(RIGHT_TOP, 14), ...lightsAlong(RIGHT_DROP, 4)],
};

const Garland: React.FC<{
  side: 'left' | 'right';
  needles: ReturnType<typeof garlandNeedles>[];
  lights: Point[];
  children: React.ReactNode;
}> = ({ side, needles, lights, children }) => (
  <div className={`xmas-garland xmas-garland--${side}`}>
    <svg viewBox={`0 0 ${GARLAND_WIDTH} ${GARLAND_HEIGHT}`} width={GARLAND_WIDTH} height={GARLAND_HEIGHT} fill="none" strokeLinecap="round">
      <defs>
        <OrnamentDefs prefix={`xmas-${side}`} />
      </defs>
      {needles.map((n, i) => (
        <g key={i}>
          <path d={n.dark} stroke="#0c3b25" strokeWidth="1.7" />
          <path d={n.mid} stroke="#1b6a40" strokeWidth="1.3" />
          <path d={n.light} stroke="#4c9c63" strokeWidth="1" />
          <path d={n.snow} stroke="#eef6ff" strokeWidth="1.6" opacity=".85" />
        </g>
      ))}
      {children}
    </svg>
    <ChristmasLights points={lights} size="4px" groups={4} />
  </div>
);

/** Garlands, fairy lights, baubles and header snow. Painted between the header's background and its content. */
export const ChristmasHeaderDecor: React.FC = React.memo(() => (
  <div className="xmas-header" aria-hidden="true">
    <Snowfall area="header" />
    <Garland side="left" {...LEFT}>
      <Ornament prefix="xmas-left" x={13} y={16} r={7} color="red" />
      <Ornament prefix="xmas-left" x={352} y={42} r={7.5} color="gold" thread={6} />
      <Ornament prefix="xmas-left" x={374} y={55} r={10.5} color="red" thread={10} />
      <Ornament prefix="xmas-left" x={402} y={50} r={8} color="gold" thread={5} />
      <Ornament prefix="xmas-left" x={428} y={39} r={6.5} color="red" thread={4} />
    </Garland>
    <Garland side="right" {...RIGHT}>
      <Ornament prefix="xmas-right" x={13} y={24} r={8} color="red" />
      <Ornament prefix="xmas-right" x={12} y={76} r={8.5} color="gold" thread={4} />
      <Ornament prefix="xmas-right" x={86} y={17} r={5} color="gold" />
      <Ornament prefix="xmas-right" x={206} y={17} r={5.5} color="red" />
      <Ornament prefix="xmas-right" x={346} y={15} r={5} color="gold" />
    </Garland>
  </div>
));

/** Rests on the corner of the logo's "i". Render inside the positioned logo row. */
export const SantaHat: React.FC = React.memo(() => (
  <svg className="xmas-santa-hat" viewBox="0 0 100 84" aria-hidden="true">
    <defs>
      <linearGradient id="xmas-hat-felt" x1=".1" y1="0" x2=".9" y2="1">
        <stop offset="0" stopColor="#f2414a" />
        <stop offset=".45" stopColor="#c8141f" />
        <stop offset="1" stopColor="#6e0712" />
      </linearGradient>
      <radialGradient id="xmas-hat-fur" cx="40%" cy="25%" r="85%">
        <stop offset="0" stopColor="#fff" />
        <stop offset=".6" stopColor="#e9eff8" />
        <stop offset="1" stopColor="#a9b8cf" />
      </radialGradient>
    </defs>
    <path d="M22 64C26 34 42 8 62 8c16 0 26 14 28 30-8-8-14-9-19-6 8 8 13 20 14 32Z" fill="url(#xmas-hat-felt)" />
    <path d="M71 32c-8-4-15-3-21 2M76 40c-7 3-11 10-12 20M40 30c-5 9-8 19-8 30" fill="none" stroke="#5c0510" strokeWidth="2.4" strokeLinecap="round" opacity=".45" />
    <path d="M44 22c5-7 11-9 17-9" fill="none" stroke="#ff9a98" strokeWidth="3" strokeLinecap="round" opacity=".7" />
    <circle cx="90" cy="44" r="9" fill="url(#xmas-hat-fur)" />
    <path d="M14 68c0-7 5-9 10-8 6-4 11-3 15-1 6-3 12-3 17 0 5-3 11-2 15 1 8-3 18-1 18 8s-6 11-12 9c-6 4-12 3-17 1-6 3-12 3-17 0-6 2-11 2-15-1-8 2-14-1-14-9Z" fill="url(#xmas-hat-fur)" />
  </svg>
));
