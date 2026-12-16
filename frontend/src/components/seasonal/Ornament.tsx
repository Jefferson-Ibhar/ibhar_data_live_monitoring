import React from 'react';

/** Gradients shared by ornaments. Each SVG declares its own copy under a unique prefix. */
export const OrnamentDefs: React.FC<{ prefix: string }> = ({ prefix }) => (
  <>
    <radialGradient id={`${prefix}-red`} cx="36%" cy="30%" r="76%">
      <stop offset="0" stopColor="#ff8f86" />
      <stop offset=".26" stopColor="#dc2430" />
      <stop offset=".68" stopColor="#8c0a1a" />
      <stop offset=".9" stopColor="#4a0410" />
      <stop offset="1" stopColor="#9c2430" />
    </radialGradient>
    <radialGradient id={`${prefix}-gold`} cx="36%" cy="30%" r="76%">
      <stop offset="0" stopColor="#fff6cf" />
      <stop offset=".28" stopColor="#f2c14e" />
      <stop offset=".68" stopColor="#a86d12" />
      <stop offset=".9" stopColor="#5f3906" />
      <stop offset="1" stopColor="#c99335" />
    </radialGradient>
    <radialGradient id={`${prefix}-champagne`} cx="36%" cy="30%" r="76%">
      <stop offset="0" stopColor="#fffdf4" />
      <stop offset=".3" stopColor="#f3dfb8" />
      <stop offset=".68" stopColor="#b89867" />
      <stop offset=".9" stopColor="#6f5733" />
      <stop offset="1" stopColor="#d8be90" />
    </radialGradient>
    <radialGradient id={`${prefix}-silver`} cx="36%" cy="30%" r="76%">
      <stop offset="0" stopColor="#ffffff" />
      <stop offset=".3" stopColor="#d3dbe6" />
      <stop offset=".68" stopColor="#8390a3" />
      <stop offset=".9" stopColor="#454f60" />
      <stop offset="1" stopColor="#b4bfce" />
    </radialGradient>
    <linearGradient id={`${prefix}-cap`}>
      <stop offset="0" stopColor="#8a5a10" />
      <stop offset=".4" stopColor="#ffe9a6" />
      <stop offset="1" stopColor="#7a4c0b" />
    </linearGradient>
  </>
);

interface OrnamentProps {
  prefix: string;
  x: number;
  y: number;
  r: number;
  color: 'red' | 'gold' | 'champagne' | 'silver';
  /** Length of the thread above the cap. */
  thread?: number;
}

/** Glossy glass bauble with a gold cap, a window highlight and a soft rim reflection. */
export const Ornament: React.FC<OrnamentProps> = ({ prefix, x, y, r, color, thread = 0 }) => (
  <g transform={`translate(${x} ${y}) scale(${r / 10})`}>
    {thread > 0 && <path d={`M0 -12V${-12 - (thread * 10) / r}`} stroke="#d9b45b" strokeWidth=".8" />}
    <circle cx="1.2" cy="1.6" r="10.4" fill="#000" opacity=".28" />
    <rect x="-2.4" y="-12.4" width="4.8" height="3.6" rx=".8" fill={`url(#${prefix}-cap)`} />
    <circle r="10" fill={`url(#${prefix}-${color})`} />
    <ellipse cx="-3.8" cy="-4.4" rx="2.9" ry="1.8" fill="#fff" opacity=".82" transform="rotate(-38 -3.8 -4.4)" />
    <path d="M-3 8.3A8.8 8.8 0 0 0 8.2 3.2" fill="none" stroke="#fff" strokeWidth=".9" strokeLinecap="round" opacity=".38" />
  </g>
);
