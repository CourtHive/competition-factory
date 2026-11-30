import type { FormatStructure, SetFormatStructure } from '@Types/scoring/types';

export const INVALID_NUMBERED_FORMAT = 'Invalid numbered set format';

export function hasNumberedSetSection(code: unknown): boolean {
  return typeof code === 'string' && /-S\d/.test(code);
}

/** Select an ordinal after the caller has established whether the final-set rule governs. */
export function governingSetFormat<F extends FormatStructure>(
  format: F | undefined,
  setNumber: number | undefined,
  final?: boolean,
): F['setFormat'] {
  if (final && format?.finalSetFormat) return format.finalSetFormat;
  return format?.numberedSetFormats?.[setNumber ?? 1] ?? format?.setFormat;
}

export function supportsNumberedSets(format: FormatStructure): boolean {
  const n = format.bestOf;
  return (
    Number.isSafeInteger(n) &&
    !!n &&
    n >= 3 &&
    n % 2 === 1 &&
    (!format.matchRoot || format.matchRoot === 'SET') &&
    !format.exactly &&
    !format.aggregate &&
    !format.matchMods?.length &&
    !format.overtimeFormat &&
    !format.matchUpConstraint &&
    !format.simplified
  );
}

/** Every segment must decide a winner so the final ordinal and the deciding set coincide. */
export function supportsNumberedSegment(set?: SetFormatStructure): boolean {
  if (!set || set.modifier || set.tiebreakSet?.modifier || set.tiebreakFormat?.modifier) return false;
  if (set.timed) return set.based !== 'P' && !!set.tiebreakFormat?.tiebreakTo;
  return !!(set.setTo || set.tiebreakSet?.tiebreakTo);
}
