/**
 * The number an award value names: a finite number, or text that reads as one (`'40'`, `'12.5'`). A policy written by
 * hand, or read from a form, can hold its awards as text; an award is a number wherever it is read, so that a total
 * built by adding awards adds. Anything else names no number.
 */
export function awardNumber(candidate: unknown): number | undefined {
  if (typeof candidate === 'number') return Number.isFinite(candidate) ? candidate : undefined;
  if (typeof candidate !== 'string' || !candidate.trim().length) return undefined;
  const value = Number(candidate);
  return Number.isFinite(value) ? value : undefined;
}
