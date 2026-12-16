import React from 'react';

export interface GiftColors {
  left: string;
  mid: string;
  right: string;
  top: string;
  ribbon: string;
  shade: string;
}

interface GiftBoxProps {
  /** Unique on the page: prefixes the gradient ids. */
  id: string;
  className: string;
  colors: GiftColors;
  shadow?: string;
}

/** Wrapped present with lit, shaded and top faces. */
export const GiftBox: React.FC<GiftBoxProps> = ({ id, className, colors, shadow = '#33507a' }) => {
  const { left, mid, right, top, ribbon, shade } = colors;
  const faces = [['l', left, mid], ['r', mid, right], ['t', top, left]] as const;
  const face = (side: 'l' | 'r' | 't') => `url(#${id}-${side})`;
  return (
    <svg className={className} viewBox="0 0 110 112">
      <defs>
        {faces.map(([side, from, to]) => (
          <linearGradient key={side} id={`${id}-${side}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={from} />
            <stop offset="1" stopColor={to} />
          </linearGradient>
        ))}
      </defs>
      <ellipse cx="57" cy="101" rx="50" ry="8" fill={shadow} opacity=".38" />
      {/* Box */}
      <path d="M12 46 56 58v46L12 88Z" fill={face('l')} />
      <path d="M56 58 98 46v42l-42 16Z" fill={face('r')} />
      <path d="M28 50 39 53v44.8L28 93.8Z" fill={ribbon} />
      <path d="M72 53 83 50v43.700l-11 4.200Z" fill={shade} />
      {/* Lid */}
      <path d="m8 36 46-13 48 13-46 14Z" fill={face('t')} />
      <path d="M8 36 56 50v11L8 47Z" fill={face('l')} />
      <path d="M56 50 102 36v11L56 61Z" fill={face('r')} />
      <path d="M27 41.5 38 44.7v11L27 52.5ZM27 41.5 74 28.200l11 3.2-47 13.300Z" fill={ribbon} />
      <path d="M73 44.8 84 41.5v11L73 55.8Z" fill={shade} />
      <path d="M25 31.2 36 28.1 84 41.5 73 44.8Z" fill={ribbon} />
      {/* Bow */}
      <path d="M54 35C34 36 22 26 28 17c6-8 22 2 26 18ZM54 35c20 1 32-9 26-18-6-8-22 2-26 18Z" fill={shade} />
      <path d="M54 35C40 34 30 27 33 21c5-5 17 3 21 14ZM54 35c14-1 24-8 21-14-5-5-17 3-21 14Z" fill={ribbon} />
      <ellipse cx="54" cy="33" rx="6" ry="5" fill={ribbon} stroke={shade} />
      <path d="M33 21c4-3 9 0 13 4M75 21c-4-3-9 0-13 4" fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" opacity=".6" />
      <path d="M10 37 56 50.6 100 37" fill="none" stroke="#fff" opacity=".4" />
    </svg>
  );
};
