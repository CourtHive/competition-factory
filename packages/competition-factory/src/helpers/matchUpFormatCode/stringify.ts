import { SET, NOAD, CONSECUTIVE, TRADITIONAL } from '@Constants/matchUpFormatConstants';
import { stringifyCombinedPointFormat } from './combinedPointFormat';
import { supportsNumberedSets, supportsNumberedSegment } from './numberedSets';
import { stringifyOvertimeFormat } from './overtimeFormat';
import { isObject } from '@Tools/objects';

// types
import type { ParsedFormat, SetFormat } from './parse';

/** The matchUpFormat code of a parsed format; undefined for anything else. */
export function stringify(matchUpFormatObject: ParsedFormat, preserveRedundant?: boolean): string | undefined;
// eslint-disable-next-line no-redeclare -- TypeScript overload, not a second implementation
export function stringify(matchUpFormatObject: unknown, preserveRedundant?: boolean): string | undefined;
// eslint-disable-next-line no-redeclare -- overload implementation
export function stringify(matchUpFormatObject: unknown, preserveRedundant?: boolean) {
  if (!isObject(matchUpFormatObject)) return undefined;
  if ((matchUpFormatObject?.bestOf || matchUpFormatObject?.exactly) && matchUpFormatObject?.setFormat) {
    // any object is accepted: getSetFormat reads each ParsedFormat field defensively and refuses a value it cannot write
    return getSetFormat(matchUpFormatObject as ParsedFormat, preserveRedundant);
  }
  return undefined;
}

function getNumber(formatstring: unknown) {
  return !Number.isNaN(Number(formatstring)) && Number(formatstring);
}

/** A count or a duration `parse` reads back: a positive whole number (numeric strings as `getNumber` reads them). */
function isPositiveCount(value: unknown) {
  return value !== null && value !== '' && Number.isSafeInteger(Number(value)) && Number(value) > 0;
}

function timedSetFormat(matchUpFormatObject: SetFormat) {
  // a timed set is written with its minutes; without them there is no code `parse` reads (`T` needs digits)
  if (!isPositiveCount(matchUpFormatObject.minutes)) return undefined;
  let value = `T${Number(matchUpFormatObject.minutes)}`;

  // Add scoring method suffix (P only, omit G since it's default)
  if (matchUpFormatObject.based === 'P') {
    value += 'P';
  }
  // Games-based ('G' or undefined) is default, no suffix needed

  // Add set-level tiebreak if present
  if (matchUpFormatObject.tiebreakFormat?.tiebreakTo) {
    value += `/TB${matchUpFormatObject.tiebreakFormat.tiebreakTo}`;
  }

  // Legacy modifier support (for formats with @); never a modifier `parse` refuses
  if (matchUpFormatObject.modifier) {
    if (!isModifierName(matchUpFormatObject.modifier)) return undefined;
    value += `@${matchUpFormatObject.modifier}`;
  }

  return value;
}

export function stringifyGameFormat(gameFormat: ParsedFormat['gameFormat']) {
  const deuceSuffix = gameFormat?.deuceAfter ? `${gameFormat.deuceAfter}D` : '';

  if (gameFormat?.type === TRADITIONAL) return `TN${deuceSuffix}`;
  // a consecutive game is won by at least one point in a row: `0C` is not a code
  if (gameFormat?.type === CONSECUTIVE && Number.isInteger(gameFormat.count) && gameFormat.count > 0)
    return `${gameFormat.count}C${deuceSuffix}`;

  return undefined;
}

/** Canonical intermediate sections and the effective final segment, including an ordinal alias. */
function stringifyNumberedSets(format: ParsedFormat, setCountValue: string | undefined, preserveRedundant?: boolean) {
  const setLimit = format.bestOf;
  let finalSetCountValue = stringifySet(format.finalSetFormat, preserveRedundant);
  const numbered: string[] = [];
  if (format.numberedSetFormats === undefined) return { numbered, finalSetCountValue };
  const overrides = format.numberedSetFormats;
  if (
    !setLimit ||
    !isObject(overrides) ||
    !supportsNumberedSets(format) ||
    !supportsNumberedSegment(format.setFormat) ||
    (format.finalSetFormat && !supportsNumberedSegment(format.finalSetFormat))
  )
    return undefined;
  for (const key of Object.keys(overrides).sort((a, b) => Number(a) - Number(b))) {
    const number = Number(key);
    if (
      !Number.isSafeInteger(number) ||
      String(number) !== key ||
      number < 2 ||
      number > setLimit ||
      !supportsNumberedSegment(overrides[number])
    )
      return undefined;
    const segment = stringifySet(overrides[number], preserveRedundant);
    if (!segment) return undefined;
    if (number === setLimit) {
      if (finalSetCountValue && finalSetCountValue !== segment) return undefined;
      finalSetCountValue = segment;
    } else if (segment !== setCountValue) numbered.push(`S${key}:${segment}`);
  }
  return { numbered, finalSetCountValue };
}

/**
 * A set count is a positive whole number whatever a score may hold: a stated `bestOf` or `exactly` that is not one
 * (0 included) is refused rather than dropped or written as a code `parse` rejects. A whole-match time limit is
 * written with its minutes, as a timed set is. A final set stated as null is no set format, and is refused too, as is
 * a combined-point final set.
 */
function hasWritableCounts(matchUpFormatObject: {
  bestOf?: unknown;
  exactly?: unknown;
  finalSetFormat?: { combinedPointTotal?: unknown } | null;
  matchUpConstraint?: { timed?: boolean; minutes?: unknown };
}): boolean {
  const { bestOf, exactly, finalSetFormat, matchUpConstraint } = matchUpFormatObject;
  if (bestOf != null && !isPositiveCount(bestOf)) return false;
  if (exactly != null && !isPositiveCount(exactly)) return false;
  if (matchUpConstraint?.timed && !isPositiveCount(matchUpConstraint.minutes)) return false;
  return finalSetFormat !== null && !finalSetFormat?.combinedPointTotal;
}

function getSetFormat(matchUpFormatObject: ParsedFormat, preserveRedundant?: boolean) {
  if (!hasWritableCounts(matchUpFormatObject)) return undefined;
  if (
    matchUpFormatObject.setFormat?.combinedPointTotal &&
    (matchUpFormatObject.bestOf !== 1 ||
      matchUpFormatObject.exactly ||
      matchUpFormatObject.aggregate ||
      matchUpFormatObject.matchMods?.length ||
      matchUpFormatObject.finalSetFormat ||
      matchUpFormatObject.gameFormat ||
      matchUpFormatObject.matchUpConstraint ||
      (matchUpFormatObject.matchRoot && matchUpFormatObject.matchRoot !== SET))
  )
    return undefined;
  const bestOfValue = getNumber(matchUpFormatObject.bestOf) || undefined;
  const exactly = getNumber(matchUpFormatObject.exactly) || undefined;
  const setLimit = bestOfValue || exactly;

  if (matchUpFormatObject.setFormat?.timed && matchUpFormatObject.simplified && setLimit === 1) {
    return matchUpFormatObject.numberedSetFormats === undefined
      ? timedSetFormat(matchUpFormatObject.setFormat)
      : undefined;
  }

  const root = matchUpFormatObject.matchRoot || SET;
  // Special case: both bestOf: 1 and exactly: 1 stringify as 'SET1' (no X suffix)
  const exactlySuffix = exactly && exactly !== 1 ? 'X' : '';
  const aggregateSuffix = matchUpFormatObject.aggregate ? 'A' : '';
  // match-level modifiers `parse` keeps but does not interpret are written back, so nothing is lost
  const matchModsSuffix = Array.isArray(matchUpFormatObject.matchMods) ? matchUpFormatObject.matchMods.join('') : '';
  const setLimitCode = (setLimit && `${root}${setLimit}${exactlySuffix}${aggregateSuffix}${matchModsSuffix}`) || '';
  const setCountValue = stringifySet(matchUpFormatObject.setFormat, preserveRedundant);
  if (!setCountValue) return undefined;
  const setCode = `S:${setCountValue}`;
  const segments = stringifyNumberedSets(matchUpFormatObject, setCountValue, preserveRedundant);
  if (!segments) return undefined;
  const { numbered, finalSetCountValue } = segments;
  const overtime = matchUpFormatObject.overtimeFormat;
  const overtimeCode = overtime
    ? stringifyOvertimeFormat(overtime, (segment) => stringifySet(segment, preserveRedundant))
    : undefined;
  if (
    overtime &&
    (!overtimeCode ||
      !matchUpFormatObject.aggregate ||
      (overtime.count === 'unlimited' && matchUpFormatObject.finalSetFormat))
  )
    return undefined;

  const finalSetCode =
    (setLimit &&
      (setLimit > 1 || overtime) &&
      finalSetCountValue &&
      // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- any falsy overtime compares, as before
      (overtime || setCountValue !== finalSetCountValue) && // don't include final set code if equivalent to other sets
      `F:${finalSetCountValue}`) ||
    '';

  const gameFormatValue = matchUpFormatObject.gameFormat && stringifyGameFormat(matchUpFormatObject.gameFormat);
  // a game format it cannot write is not written as `G:undefined` (validator debate G8)
  if (matchUpFormatObject.gameFormat && !gameFormatValue) return undefined;
  // the default traditional game is not written: `-G:TN` is an equivalent spelling of no `-G:`
  const gameCode = gameFormatValue && gameFormatValue !== 'TN' ? `G:${gameFormatValue}` : '';

  const matchUpConstraint = matchUpFormatObject.matchUpConstraint;
  const matchUpConstraintCode = matchUpConstraint?.timed ? `M:T${Number(matchUpConstraint.minutes)}` : '';

  if (setLimitCode) {
    return [
      setLimitCode,
      setCode,
      ...numbered,
      gameCode,
      overtimeCode && `O:${overtimeCode}`,
      finalSetCode,
      matchUpConstraintCode,
    ]
      .filter(Boolean)
      .join('-');
  }
  return undefined;
}

export function stringifySet(setObject: SetFormat | undefined, preserveRedundant?: boolean) {
  // null is an object to `typeof`: it is no set format, and is not handed to `Object.keys`
  if (setObject && typeof setObject === 'object' && Object.keys(setObject).length) {
    if (setObject.combinedPointTotal) return stringifyCombinedPointFormat(setObject);
    if (setObject.timed) return timedSetFormat(setObject);
    if (setObject.outs) return `O${setObject.outs}`;
    if (setObject.shootout) return `SO${setObject.shootout}`;
    if (setObject.tiebreakSet) return tiebreakFormat(setObject.tiebreakSet);
    const setToValue = getNumber(setObject.setTo);
    if (setToValue) {
      const NoAD = (setObject.NoAD && NOAD) || '';
      const winByValue = getNumber(setObject.winBy);
      const setTiebreakValue = tiebreakFormat(setObject.tiebreakFormat);
      const setTiebreakCode = (setTiebreakValue && `/${setTiebreakValue}`) || '';
      // WB modifier is only meaningful when there is no tiebreak; emit when winBy
      // differs from the no-tiebreak default of 2. Works for both explicit
      // `noTiebreak: true` shapes and shapes that simply omit `tiebreakFormat`.
      const winByCode = winByValue && winByValue !== 2 && !setTiebreakValue ? `WB${winByValue}` : '';
      const tiebreakAtValue = getNumber(setObject.tiebreakAt);
      // `@{at}` is when the tiebreak is played: with no tiebreak there is none to write (`6@5` is not a code)
      const tiebreakAtCode =
        (setTiebreakValue &&
          tiebreakAtValue &&
          (tiebreakAtValue !== setToValue || preserveRedundant) &&
          `@${tiebreakAtValue}`) ||
        '';
      if (setTiebreakValue !== false) {
        return `${setToValue}${NoAD}${winByCode}${setTiebreakCode}${tiebreakAtCode}`;
      }
    }
  }
  return undefined;
}

function tiebreakFormat(tieobject: SetFormat['tiebreakFormat']) {
  if (tieobject) {
    if (typeof tieobject === 'object' && !tieobject.tiebreakTo) {
      return '';
    } else if (typeof tieobject === 'object' && getNumber(tieobject.tiebreakTo)) {
      let value = `TB${tieobject.tiebreakTo}${tieobject.NoAD ? NOAD : ''}`;
      if (tieobject.modifier && !isModifierName(tieobject.modifier)) return false;
      if (tieobject.modifier) value += `@${tieobject.modifier}`;
      return value;
    } else {
      return false;
    }
  }
  return undefined;
}

/** A modifier `parse` reads: upper-case letters, not containing `NOAD`. */
function isModifierName(modifier: unknown): boolean {
  return typeof modifier === 'string' && /^[A-Z]+$/.test(modifier) && !modifier.includes(NOAD);
}
