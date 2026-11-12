import React, { useMemo } from 'react';
import { faceFor } from '../../lib/avatar.js';

/** Procedural player head. Decorative: the bot's name is always rendered next to it. */
export function PixelAvatar({ name, size = 40, className = '' }: { name: string; size?: number; className?: string }) {
  const face = useMemo(() => faceFor(name), [name]);
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 8 8"
      shapeRendering="crispEdges"
      className={`shrink-0 rounded-[5px] ${className}`}
      style={{ background: face.background, boxShadow: 'inset 0 0 0 1px rgb(0 0 0 / 0.35)' }}
    >
      {face.pixels.map((p, i) => (
        <rect key={i} x={p.x} y={p.y} width={1} height={1} fill={p.fill} />
      ))}
    </svg>
  );
}
