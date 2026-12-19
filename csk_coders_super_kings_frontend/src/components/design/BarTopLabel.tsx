import type { ReactNode } from 'react';

interface BarTopLabelProps {
  x?: number | string;
  y?: number | string;
  width?: number | string;
  value?: ReactNode;
}

/**
 * Value above a chart bar, on one line (never wrapped), with a thin halo in the card colour so
 * it stays readable when a line (e.g. a target) passes behind it. Use as
 * <LabelList dataKey="text" content={BarTopLabel} />.
 */
export function BarTopLabel({ x = 0, y = 0, width = 0, value }: BarTopLabelProps) {
  if (value === undefined || value === null || value === '') return null;
  return (
    <text
      x={Number(x) + Number(width) / 2}
      y={Number(y) - 7}
      textAnchor="middle"
      fill="var(--foreground)"
      stroke="var(--card)"
      strokeWidth={4}
      strokeLinejoin="round"
      paintOrder="stroke"
      fontSize={11}
      fontWeight={600}
      style={{ whiteSpace: 'pre' }}
    >
      {value}
    </text>
  );
}
