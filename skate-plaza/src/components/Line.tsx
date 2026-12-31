/** Remi's unfinished line. One stroke: push, ollie, grind, and as much of the landing as you've earned. */
const D = 'M2 40 H86 C100 40 104 8 124 8 C142 8 144 26 158 26 H262 L318 58 H372 C388 58 390 30 408 30 C424 30 428 58 446 58 H560 C590 58 600 22 634 22 H700';
export function Line({ progress, className = '' }: { progress: number; className?: string }) {
  const p = Math.max(0, Math.min(1, progress));
  return (
    <svg className={`line ${className}`} viewBox="0 0 702 66" aria-hidden="true" preserveAspectRatio="xMinYMid meet">
      <path d={D} pathLength={1} className="line-rest" />
      <path d={D} pathLength={1} className="line-done" style={{ strokeDashoffset: 1 - p }} />
    </svg>
  );
}
