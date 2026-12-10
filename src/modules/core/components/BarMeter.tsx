import { cn } from '../utils/cn';

type Props = {
  value: number;
  /** The largest value in the set: its bar fills the width. */
  max: number;
  /** Width classes; default suits a table cell. */
  className?: string;
};

/**
 * A horizontal bar for one value out of a set, for comparing rows in a table. Square at the start,
 * rounded at the end. Show the number beside it: the bar is hidden from screen readers.
 */
export function BarMeter({ value, max, className }: Props) {
  const pct = max > 0 ? (Math.max(0, value) / max) * 100 : 0;
  return (
    <svg className={cn('block h-3 w-28 sm:w-64 lg:w-96', className)} aria-hidden>
      {pct > 0 && (
        <>
          <rect width={`${pct}%`} height="100%" rx={4} className="fill-chart-1" />
          {/* Covers the start's rounding so the bar sits square on its baseline. */}
          <rect width={`${pct / 2}%`} height="100%" className="fill-chart-1" />
        </>
      )}
    </svg>
  );
}
