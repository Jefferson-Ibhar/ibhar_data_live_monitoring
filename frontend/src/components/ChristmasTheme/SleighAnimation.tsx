import React from 'react';
import './SleighAnimation.css';

const Reindeer: React.FC<{ x: number; y: number; far?: boolean; redNose?: boolean; hop: number }> = ({
  x,
  y,
  far,
  redNose,
  hop,
}) => (
  <g transform={`translate(${x} ${y})`} opacity={far ? 0.75 : 1}>
   <g className="xmas-deer-hop" style={{ animationDelay: `${hop}s` }}>
    <path d="M78 60 91 69 88 84M34 62 24 74 12 82" fill="none" stroke="#4a2c17" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M20 47c-6-5-9-2-8 3 2 4 6 5 9 4Z" fill="#f3e7d6" />
    <path d="M18 52c0-9 10-14 26-13 12 1 22 1 30-3 7-5 12-12 17-18l12 6c-3 9-5 20-12 31-6 8-16 9-34 8-12 4-22 5-30 3-6-2-9-7-9-14Z" fill="url(#xmas-deer)" />
    <path d="M88 20c1-8 8-12 15-9 7 4 14 6 16 10 1 5-3 7-9 6-7 2-12 3-17 1Z" fill="url(#xmas-deer)" />
    <path d="M91 14 81 9c1 6 5 8 9 9Z" fill="#7a4d2b" />
    <circle cx="104" cy="17" r="1.5" fill="#140a05" />
    <circle cx="118.5" cy="22" r="2.4" fill={redNose ? '#e02431' : '#2b1a10'} />
    <path d="M96 12C90 4 88-4 92-15M90-1 82-8M91-7l8-6M99 11c0-8 3-14 10-20M102 0l9-1M105-5l1-9" fill="none" stroke="#c9a77c" strokeWidth="2.2" strokeLinecap="round" />
    <path d="M84 56 98 66 106 78M28 60 16 70 18 84" fill="none" stroke="#6b4224" strokeWidth="4.6" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M44 39c8 1 14 1 20 0l2 22c-8 1-16 2-22 3Z" fill="#a81420" stroke="#e8bd55" strokeWidth="1.5" />
    <path d="M78 35c4 5 9 8 15 9" fill="none" stroke="#b5161f" strokeWidth="4" />
    <path d="M78 35c4 5 9 8 15 9" fill="none" stroke="#ffdb7a" strokeWidth="2" strokeDasharray=".1 5" strokeLinecap="round" />
   </g>
  </g>
);

/**
 * Santa's sleigh travelling along the snow line with the reindeer bounding ahead. Halfway across it
 * stops while Santa stands and waves. CSS animations only, no JavaScript.
 */
export const SleighAnimation: React.FC = React.memo(() => (
  <div className="xmas-sleigh">
    <svg viewBox="0 -42 560 160">
      <defs>
        <linearGradient id="xmas-deer" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#b98253" />
          <stop offset=".55" stopColor="#8a5830" />
          <stop offset="1" stopColor="#57331a" />
        </linearGradient>
        <linearGradient id="xmas-sleigh-red" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f0454c" />
          <stop offset=".35" stopColor="#c3141f" />
          <stop offset="1" stopColor="#650812" />
        </linearGradient>
        <linearGradient id="xmas-sleigh-gold" gradientUnits="userSpaceOnUse" x1="0" y1="30" x2="0" y2="106">
          <stop offset="0" stopColor="#fff0b8" />
          <stop offset=".5" stopColor="#e0a83a" />
          <stop offset="1" stopColor="#a87018" />
        </linearGradient>
        <radialGradient id="xmas-sack" cx="38%" cy="28%" r="80%">
          <stop offset="0" stopColor="#c79a62" />
          <stop offset=".6" stopColor="#8d6233" />
          <stop offset="1" stopColor="#4b3014" />
        </radialGradient>
      </defs>

      <Reindeer x={318} y={10} far hop={-0.25} />
      <Reindeer x={176} y={10} far hop={-0.55} />
      <Reindeer x={436} y={18} redNose hop={0} />
      <Reindeer x={290} y={18} hop={-0.3} />
      <Reindeer x={148} y={18} hop={-0.6} />
      {/* Reins */}
      <path d="M112 46C150 68 190 70 228 58S330 72 370 58s110 14 146-2" fill="none" stroke="url(#xmas-sleigh-gold)" strokeWidth="1.6" />

      {/* Sack of presents */}
      <path d="M20 60C8 36 18 12 40 12c22 0 34 22 28 50Z" fill="url(#xmas-sack)" />
      <path d="M30 17c6-8 14-8 22-2" fill="none" stroke="#e0b060" strokeWidth="3.5" strokeLinecap="round" />

      {/* Santa, standing up in the sleigh */}
      <g transform="translate(0 -18)">
        <path d="M62 86C58 44 66 34 80 34s22 12 20 52Z" fill="url(#xmas-sleigh-red)" />
        <path d="M64 50c12 3 24 3 35 0" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
        <path d="M63 70c12 2 25 2 37 0" fill="none" stroke="#1c120d" strokeWidth="6" />
        <rect x="76" y="66" width="10" height="8" rx="1.5" fill="none" stroke="#f0c453" strokeWidth="2" />
        <path d="M84 46c10 2 18 3 26 0" fill="none" stroke="#b5121d" strokeWidth="8" strokeLinecap="round" />
        <circle cx="113" cy="45" r="4.5" fill="#1c120d" />
        <circle cx="84" cy="23" r="9.5" fill="#f0c3a0" />
        <path d="M76 24c0 14 5 20 12 20 6 0 9-8 7-17-4 3-7 1-9-1-4 2-7 1-10-2Z" fill="#fff" />
        <path d="M72 19C70 6 80-2 90 2c5 3 7 9 6 15Z" fill="url(#xmas-sleigh-red)" />
        <path d="M80 2C72 0 67 5 67 11" fill="none" stroke="#c3141f" strokeWidth="6" strokeLinecap="round" />
        <path d="M73 19c7-4 15-5 23-2" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
        <circle cx="66" cy="14" r="4" fill="#fff" />
        <circle cx="90" cy="22" r="1.2" fill="#22140c" />
        {/* Waving arm */}
        <g className="xmas-santa-wave">
          <path d="M70 44C62 36 57 26 56 14" fill="none" stroke="#c3141f" strokeWidth="8" strokeLinecap="round" />
          <path d="M51 17h10" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
          <path d="M52 13c-1-5 0-9 4-9 3 0 5 3 4 9Z" fill="#1c120d" />
          <path d="M51 10c-3-2-4-4-2-5 2 0 3 2 3 4Z" fill="#1c120d" />
        </g>
      </g>


      {/* Body and runners */}
      <path d="M8 46C4 34 18 30 22 42c4 14 14 18 34 18h34c16 0 24-8 28-20 2-7 12-6 11 2-2 24-10 46-32 46H42C20 88 12 68 8 46Z" fill="url(#xmas-sleigh-red)" stroke="url(#xmas-sleigh-gold)" strokeWidth="2.6" />
      <path d="M28 66c6 4 14 5 26 5h38c10 0 18-3 23-9" fill="none" stroke="#ff9d97" strokeWidth="2" strokeLinecap="round" opacity=".6" />
      <path d="M50 79c4-6 10-6 14 0 4-6 10-6 14 0 4-6 10-6 14 0" fill="none" stroke="url(#xmas-sleigh-gold)" strokeWidth="1.8" />
      <path d="M44 88v13M94 88v13" fill="none" stroke="#d09a34" strokeWidth="3.5" />
      <path d="M8 102h112c14 0 22-8 18-18-2-5-9-4-9 1" fill="none" stroke="url(#xmas-sleigh-gold)" strokeWidth="3.8" strokeLinecap="round" />
    </svg>
  </div>
));
