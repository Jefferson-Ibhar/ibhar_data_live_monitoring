import React from 'react';
import { garlandNeedles, type Point } from '../seasonal/artwork';
import { GARLAND_HEIGHT, GARLAND_WIDTH, LEFT_CURVE, lightsAlong, RIGHT_DROP, RIGHT_TOP } from '../seasonal/garlandLayout';
import { Ornament, OrnamentDefs } from '../seasonal/Ornament';
import { NewYearLights } from './NewYearLights';
import './NewYearHeaderDecor.css';

const LEFT = { tinsel: [garlandNeedles(LEFT_CURVE, 900, 9, 21)], lights: lightsAlong(LEFT_CURVE, 16) };
const RIGHT = {
  tinsel: [garlandNeedles(RIGHT_TOP, 800, 9, 22), garlandNeedles(RIGHT_DROP, 180, 10, 23)],
  lights: [...lightsAlong(RIGHT_TOP, 14), ...lightsAlong(RIGHT_DROP, 4)],
};

interface HangingProps {
  /** Attachment point and size in garland pixels. */
  x: number;
  y: number;
  r: number;
  thread: number;
  kind: 'gold' | 'champagne' | 'silver' | 'star';
}

/** Each hanging piece is its own small layer, so its sway never repaints the garland. */
const Hanging: React.FC<HangingProps> = ({ x, y, r, thread, kind }) => {
  const width = r * 2 + 6;
  const height = thread + r * 2 + 8;
  const id = `ny-hang-${x}-${y}`;
  const centerY = height - r - 3;
  return (
    <svg
      className="ny-hanging"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      style={{ left: x - width / 2, top: y, animationDuration: `${5 + (x % 7) * 0.5}s`, animationDelay: `${-(x % 11)}s` }}
    >
      <defs>
        <OrnamentDefs prefix={id} />
      </defs>
      <path d={`M${width / 2} 0V${centerY - r}`} stroke="#d9b45b" strokeWidth=".8" />
      {kind === 'star' ? (
        <g transform={`translate(${width / 2} ${centerY}) scale(${r / 50})`}>
          <StarFacets />
        </g>
      ) : (
        <Ornament prefix={id} x={width / 2} y={centerY} r={r} color={kind} />
      )}
    </svg>
  );
};

/** Faceted five-pointed star with a radius of 50, centred on 0,0: each point has a lit and a shaded half. */
export const StarFacets: React.FC = () => (
  <>
    {Array.from({ length: 5 }, (_, i) => (
      <g key={i} transform={`rotate(${i * 72})`}>
        <path d="M0 0-11.8-16.2 0-50Z" fill={i < 1 || i > 2 ? '#ffe9a6' : '#e2ad45'} />
        <path d="M0 0 11.8-16.2 0-50Z" fill={i < 1 || i > 2 ? '#d1952b' : '#8a5a12'} />
      </g>
    ))}
  </>
);

const Garland: React.FC<{
  side: 'left' | 'right';
  tinsel: ReturnType<typeof garlandNeedles>[];
  lights: Point[];
  children: React.ReactNode;
}> = ({ side, tinsel, lights, children }) => (
  <div className={`ny-garland ny-garland--${side}`}>
    <svg
      className="ny-tinsel"
      viewBox={`0 0 ${GARLAND_WIDTH} ${GARLAND_HEIGHT}`}
      width={GARLAND_WIDTH}
      height={GARLAND_HEIGHT}
      fill="none"
      strokeLinecap="round"
    >
      {tinsel.map((t, i) => (
        <g key={i}>
          <path d={t.dark} stroke="#7a5214" strokeWidth="1.6" />
          <path d={t.mid} stroke="#c9932f" strokeWidth="1.3" />
          <path d={t.light} stroke="#ffe08c" strokeWidth="1.1" />
          <path d={t.snow} stroke="#fffaf0" strokeWidth="1.2" />
        </g>
      ))}
    </svg>
    <NewYearLights points={lights} size="3.5px" groups={4} />
    {children}
  </div>
);

/** Gold tinsel, lights, hanging ornaments and stars. Painted between the header's background and its content. */
export const NewYearHeaderDecor: React.FC = React.memo(() => (
  <div className="ny-header" aria-hidden="true">
    <Garland side="left" {...LEFT}>
      <Hanging x={350} y={20} r={7} thread={8} kind="champagne" />
      <Hanging x={374} y={28} r={10} thread={10} kind="gold" />
      <Hanging x={401} y={32} r={10} thread={5} kind="star" />
      <Hanging x={428} y={23} r={6.5} thread={9} kind="silver" />
    </Garland>
    <Garland side="right" {...RIGHT}>
      <Hanging x={13} y={12} r={7.5} thread={2} kind="champagne" />
      <Hanging x={13} y={62} r={8.5} thread={2} kind="star" />
      <Hanging x={86} y={9} r={5} thread={0} kind="gold" />
      <Hanging x={206} y={9} r={5} thread={0} kind="silver" />
      <Hanging x={346} y={7} r={5} thread={0} kind="champagne" />
    </Garland>
  </div>
));

/** Rests on the corner of the logo's "i". Render inside the positioned logo row. */
export const PartyHat: React.FC = React.memo(() => (
  <svg className="ny-party-hat" viewBox="0 0 80 100" aria-hidden="true">
    <defs>
      <linearGradient id="ny-hat-cone">
        <stop offset="0" stopColor="#a8701a" />
        <stop offset=".32" stopColor="#ffe9a6" />
        <stop offset=".6" stopColor="#dca237" />
        <stop offset="1" stopColor="#6f470b" />
      </linearGradient>
      <radialGradient id="ny-hat-pom" cx="38%" cy="32%" r="75%">
        <stop offset="0" stopColor="#fff" />
        <stop offset=".5" stopColor="#f7e6bd" />
        <stop offset="1" stopColor="#b98f45" />
      </radialGradient>
      <clipPath id="ny-hat-clip">
        <path d="M40 14 70 86Q40 98 10 86Z" />
      </clipPath>
    </defs>
    <path d="M40 14 70 86Q40 98 10 86Z" fill="url(#ny-hat-cone)" />
    <g clipPath="url(#ny-hat-clip)" fill="none" stroke="#14224a" strokeWidth="6.5" opacity=".82">
      <path d="M20 42Q42 50 64 34M8 66Q42 76 76 54M4 90Q44 100 80 78" />
    </g>
    <path d="M37 26 22 82" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity=".35" />
    <path d="M10 86Q40 98 70 86" fill="none" stroke="#fff0c4" strokeWidth="7" strokeLinecap="round" strokeDasharray=".1 7.6" />
    <circle cx="40" cy="13" r="10.5" fill="url(#ny-hat-pom)" />
  </svg>
));
