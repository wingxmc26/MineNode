import React from 'react';

/** A 5x5 block "N" with one gold block, drawn as crisp squares like everything else that is a pixel in this UI. */
export function BrandMark({ size = 28 }: { size?: number }) {
  const g = '#34d399';
  const cells: Array<[number, number, string]> = [
    [0, 0, g], [0, 1, g], [0, 2, g], [0, 3, g], [0, 4, g],
    [1, 1, g], [2, 2, '#f0b445'], [3, 3, g],
    [4, 0, g], [4, 1, g], [4, 2, g], [4, 3, g], [4, 4, g],
  ];
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 5 5" shapeRendering="crispEdges" className="shrink-0 rounded-[6px] bg-surface-2 p-[3px] ring-1 ring-edge-2">
      {cells.map(([x, y, fill], i) => <rect key={i} x={x} y={y} width={1} height={1} fill={fill} />)}
    </svg>
  );
}

export function Wordmark() {
  return <span className="font-pixel text-[19px] font-bold leading-none tracking-wide text-ink">MineNode</span>;
}
