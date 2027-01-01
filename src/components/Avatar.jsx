import React from 'react';
import { getInitial } from '../lib/roomCode.js';

export default function Avatar({
  name = '',
  src = null,
  size = 48,
  rounded = 'full', // 'full' | 'square'
  className = '',
}) {
  const radiusClass = rounded === 'square' ? 'rounded-[6px]' : 'rounded-full';
  const fontSize = Math.max(12, Math.round(size * 0.42));

  if (src) {
    return (
      <img
        src={src}
        alt={name || 'Profile'}
        style={{ width: size, height: size }}
        className={`${radiusClass} object-cover bg-[#0a0c0f] border border-white/10 shrink-0 select-none ${className}`}
      />
    );
  }

  return (
    <div
      style={{ width: size, height: size, fontSize }}
      className={`${radiusClass} flex items-center justify-center bg-[#23272f] border border-white/10 font-semibold text-[#f4f6f8] shrink-0 select-none ${className}`}
    >
      {getInitial(name)}
    </div>
  );
}
