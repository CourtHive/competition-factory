import { isISODateString } from '@Tools/dateTime';
import { competitionNowMs } from '@Tools/clock';

/**
 * The instant a publishing judgement is made against. A clock is an input: pass `asOf` to judge at a
 * known instant, which also makes a test independent of the clock. Without it, the competition clock: the tournament
 * visibility queries are governor functions and keep that fallback. The publishing checks use `readAsOfMs`.
 */
export function asOfTime(asOf?: Date | string): number {
  if (asOf instanceof Date) return asOf.getTime();
  if (typeof asOf === 'string' && isISODateString(asOf)) return new Date(asOf).getTime();
  return competitionNowMs();
}

/**
 * The instant a publishing check judges at, or `undefined` when `asOf` is missing or unreadable (not a valid `Date`
 * and not an ISO date string). The publishing checks have no implicit "now" since 8.0.0: on `undefined` they
 * withhold where an embargo exists, judging it still in force; a detail without an embargo is unaffected.
 */
export function readAsOfMs(asOf: unknown): number | undefined {
  let ms = Number.NaN;
  if (asOf instanceof Date) ms = asOf.getTime();
  else if (typeof asOf === 'string' && isISODateString(asOf)) ms = new Date(asOf).getTime();
  return Number.isFinite(ms) ? ms : undefined;
}
