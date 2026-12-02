import { requiredAsOf } from './asOfDate';

/** Encode `asOf` with a local-hour offset. `asOf` is required: missing or unreadable throws a `RangeError`. */
export function generateTimeCode(index: number | undefined, asOf: Date | string): string {
  if (typeof index !== 'number' || isNaN(index)) index = 0;
  const uidate = requiredAsOf('generateTimeCode', asOf);
  uidate.setHours(uidate.getHours() + index);
  return uidate.getTime().toString(36).slice(-6).toUpperCase();
}
