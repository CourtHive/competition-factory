import { PublishingDetail } from '@Types/publishingTypes';
import { isISODateString } from '@Tools/dateTime';
import { readAsOfMs } from './asOfTime';

/**
 * Whether the detail's embargo lifts after `asOf`. A clock is an input: inside an engine, pass the call's instant
 * (`tools.competitionNow()`). `asOf` is required: when it is missing or unreadable the check withholds where an embargo
 * exists, answering `true` for a detail with an embargo (still in force) and `false` for one without.
 */
export function isEmbargoed(detail: PublishingDetail | undefined, asOf: Date | string): boolean {
  const embargo = detail?.embargo;
  if (!embargo || !isISODateString(embargo)) return false;
  const asOfMs = readAsOfMs(asOf);
  if (asOfMs === undefined) return true;
  return new Date(embargo).getTime() > asOfMs;
}

/**
 * Published, and its embargo (if any) has lifted at `asOf`. `asOf` is required: when it is missing or unreadable an
 * embargo counts as still in force, so an embargoed detail answers `false`; a published detail without one is visible.
 */
export function isVisiblyPublished(detail: PublishingDetail | undefined, asOf: Date | string): boolean {
  return !!detail?.published && !isEmbargoed(detail, asOf);
}
