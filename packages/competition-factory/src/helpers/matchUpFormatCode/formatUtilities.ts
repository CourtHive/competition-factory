import { governingSetFormat } from '@Helpers/matchUpFormatCode/numberedSets';
// Format Converter Module

import type { FormatStructure, SetFormatStructure, GameFormatStructure } from '@Types/scoring/types';
import { finalSetGoverns } from '@Helpers/matchUpFormatCode/aggregateDecider';
import { stringify, stringifySet, stringifyGameFormat } from '@Helpers/matchUpFormatCode/stringify';
import { parse } from '@Helpers/matchUpFormatCode/parse';

/**
 * Validate a format code (either type)
 *
 * @param code - Format code to validate
 * @returns true if valid
 */
export function isValidFormat(code: string): boolean {
  return parse(code) !== undefined;
}

/**
 * Extract format properties from parsed Factory format
 * Maps Factory structure to UMO-compatible properties
 *
 * @param parsedFormat - Parsed format from Factory
 * @returns Object with UMO-compatible properties
 */
export function extractFormatProperties(parsedFormat: any) {
  const { bestOf, exactly, setFormat, finalSetFormat } = parsedFormat;

  return {
    // Match level
    bestOf,
    exactly,

    ...(parsedFormat.numberedSetFormats && { numberedSetFormats: parsedFormat.numberedSetFormats }),

    // Set level
    setThreshold: setFormat?.setTo,
    setMinDiff: setFormat?.noTiebreak ? (setFormat.winBy ?? 2) : 0,
    setHasDecider: !!setFormat?.tiebreakFormat || !!setFormat?.tiebreakSet,
    setWinBy: setFormat?.winBy,

    // Tiebreak level
    tiebreakAt: setFormat?.tiebreakAt || setFormat?.setTo,
    tiebreakTo: setFormat?.tiebreakFormat?.tiebreakTo || setFormat?.tiebreakSet?.tiebreakTo,
    tiebreakSet: setFormat?.tiebreakSet,
    noTiebreak: setFormat?.noTiebreak,

    // Scoring options
    noAd: setFormat?.NoAD || false,

    // Timed sets
    timed: setFormat?.timed || false,
    minutes: setFormat?.minutes,
    based: setFormat?.based,

    // Final set differences
    finalSetDiffers: !!finalSetFormat,
    finalSetThreshold: finalSetFormat?.setTo,
    finalSetTiebreakAt: finalSetFormat?.tiebreakAt,
    finalSetTiebreakTo: finalSetFormat?.tiebreakFormat?.tiebreakTo || finalSetFormat?.tiebreakSet?.tiebreakTo,
    finalSetNoTiebreak: finalSetFormat?.noTiebreak,
    finalSetWinBy: finalSetFormat?.winBy,
  };
}

/**
 * Get format description from code
 *
 * @param code - Format code
 * @returns Human-readable description
 */
export function getFormatDescription(code: string): string | undefined {
  const parsed = parse(code);
  if (parsed) {
    if (parsed.numberedSetFormats) {
      const sections = [`default set ${stringifySet(parsed.setFormat)}`];
      for (const [number, segment] of Object.entries(parsed.numberedSetFormats))
        sections.push(`set ${number} ${stringifySet(segment)}`);
      if (parsed.finalSetFormat) sections.push(`deciding set ${stringifySet(parsed.finalSetFormat)}`);
      if (parsed.gameFormat) sections.push(`games ${stringifyGameFormat(parsed.gameFormat)}`);
      return `Best of ${parsed.bestOf} sets, ${sections.join(', ')}`;
    }
    const props = extractFormatProperties(parsed);

    let desc = '';
    if (props.bestOf) {
      desc += `Best of ${props.bestOf} sets, `;
    } else if (props.exactly) {
      desc += `Exactly ${props.exactly} sets, `;
    }

    if (props.noAd) {
      desc += 'No-Ad, ';
    } else {
      desc += 'Advantage, ';
    }

    desc += `${props.setThreshold} games for set`;

    if (props.tiebreakTo) {
      desc += `, Tiebreak to ${props.tiebreakTo}`;
    }

    if (props.finalSetDiffers) {
      desc += ', final set ';
      if (props.finalSetNoTiebreak) {
        const finalWinBy = props.finalSetWinBy ?? 2;
        desc += `by ${finalWinBy} game${finalWinBy === 1 ? '' : 's'}`;
      } else if (props.finalSetTiebreakTo) {
        desc += `tiebreak to ${props.finalSetTiebreakTo}`;
      }
    }

    return desc;
  }

  return undefined;
}

/**
 * Compare two format codes for equivalence
 *
 * @param code1 - First format code
 * @param code2 - Second format code
 * @returns true if formats are equivalent
 */
export function areFormatsEquivalent(code1: string, code2: string): boolean {
  const parsed1 = parse(code1);
  const parsed2 = parse(code2);

  if (!parsed1 || !parsed2) {
    return false;
  }

  return stringify(parsed1) === stringify(parsed2);
}

// ============================================================================
// Scoring Inference Functions
// ============================================================================

/**
 * Determine the set type for a given set index based on the format
 */
export type SetType = 'standard' | 'tiebreakOnly' | 'timed' | 'matchTiebreak';

export function resolveSetType(
  formatStructure: FormatStructure,
  setsWon: [number, number],
  setNumber?: number,
): SetType {
  const isDecidingSet = isLiveDecidingSet(formatStructure, setsWon, setNumber);

  if (isDecidingSet && formatStructure.finalSetFormat) {
    const ff = formatStructure.finalSetFormat;
    if (ff.tiebreakSet) return 'matchTiebreak';
    if (ff.timed) return 'timed';
    return 'standard';
  }

  const sf = governingSetFormat(formatStructure, setNumber ?? setsWon[0] + setsWon[1] + 1);
  if (!sf) return 'standard';

  if (sf.tiebreakSet) return 'tiebreakOnly';
  if (sf.timed) return 'timed';
  return 'standard';
}

/**
 * Whether the set this format describes is decided by a tiebreak at games-all.
 *
 * `parse` writes `noTiebreak: true` and no `tiebreakAt` for an advantage set (`S:6`, `F:6`, `S:5WB1`);
 * a hand-built format carrying neither tiebreak field is read the same way. Every site below used to
 * derive `tiebreakAt ?? setTo` and treat games-all as a tiebreak whatever the format said — measured
 * 2026-10-02, the engine played a full TB7 at six-all in `SET1-S:6` and ended it 7-6(7-0) COMPLETED,
 * a set `checkSetIsComplete` then called unfinished. Only the deciding set's `noTiebreak` was read.
 */
export function setHasTiebreak(setFormat?: SetFormatStructure): boolean {
  if (!setFormat || setFormat.noTiebreak) return false;
  return !!setFormat.tiebreakFormat || typeof setFormat.tiebreakAt === 'number';
}

/**
 * Whether a standard set at these games is playing its tiebreak. `activeSetFormat` must be the format
 * governing the set in play (the final-set format in the live deciding set): scoring, the score
 * situation, points-to and server derivation all read this one predicate, so they cannot disagree
 * about whether a tiebreak is under way.
 */
export function isStandardSetTiebreak(
  activeSetFormat: SetFormatStructure | undefined,
  side1Games: number,
  side2Games: number,
): boolean {
  if (!activeSetFormat || !setHasTiebreak(activeSetFormat)) return false;
  const setTo = activeSetFormat.setTo || 6;
  const tiebreakAt = (typeof activeSetFormat.tiebreakAt === 'number' ? activeSetFormat.tiebreakAt : undefined) ?? setTo;
  return side1Games === tiebreakAt && side2Games === tiebreakAt;
}

/**
 * The margin a tiebreak is won by: one when it is no-ad, or when its target is one (an `F:TB1` decider is
 * a single sudden-death point); otherwise two. Scoring, points-to, score entry, the
 * complement and the validators all read this one rule.
 */
export function tiebreakMargin(tiebreakTo: number | undefined, NoAD?: boolean): number {
  if (NoAD) return 1;
  return typeof tiebreakTo === 'number' ? Math.min(2, tiebreakTo) : 2;
}

/** Which inputs a segment can be scored with: points, games, or set totals (addSet). */
export type InputLevels = { point: boolean; game: boolean; set: boolean };

/**
 * The inputs a set format can be scored with. A parser-valid format is not a promise of a point model:
 * a segment of outs (innings, halves) has no point or game model here, so it takes set totals only
 * rather than having its points scored as tennis; a combined-point total has no games. The engine's
 * refusals read this, so what it reports and what it accepts cannot disagree.
 */
export function inputLevels(setFormat?: SetFormatStructure): InputLevels {
  // a shootout is entered as its final tally
  if (setFormat?.outs || setFormat?.shootout) return { point: false, game: false, set: true };
  if (setFormat?.combinedPointTotal) return { point: true, game: false, set: true };
  return { point: true, game: true, set: true };
}

/** The refusal for an input a segment cannot take. */
export function inputLevelError(level: 'point' | 'game'): Error {
  return new Error(`This segment takes set totals (addSet), not ${level} input`);
}

/**
 * Whether the set in play is the one the final-set format governs (spec § 3.2). In a best of N that is the
 * set played with both sides one set from winning, and set N whatever the count when it starts: a timed
 * segment closed level wins no set, so `SET3-S:T10-F:T10/TB7` can reach set three at 1-0, and set three
 * still plays its declared `/TB7`. An exactly format's final set is set N, and an
 * aggregate format's sudden-death decider is set N + 1 by number and never one of the N
 * (`aggregateDeciderSetNumber`).
 */
export function isLiveDecidingSet(
  formatStructure: FormatStructure,
  setsWon: [number, number],
  setNumber?: number,
): boolean {
  const bestOf = formatStructure.bestOf || formatStructure.exactly || 3;
  const setsToWin = Math.ceil(bestOf / 2);
  const bothOneFromWinning = setsWon[0] === setsToWin - 1 && setsWon[1] === setsToWin - 1;
  return finalSetGoverns(formatStructure, setNumber, bothOneFromWinning || setNumber === bestOf);
}

/**
 * Calculate minimum points to win a game in the current context
 *
 * Returns undefined if not deterministic (timed sets)
 */
export function getPointsToGame(
  formatStructure: FormatStructure,
  context: { isDecidingSet: boolean; inTiebreak: boolean; isFinalSetTiebreak: boolean; setNumber?: number },
): number | undefined {
  const { isDecidingSet, inTiebreak, isFinalSetTiebreak } = context;
  const sf = governingSetFormat(formatStructure, context.setNumber, isDecidingSet);

  if (sf?.timed) return undefined;

  if (isFinalSetTiebreak) {
    return formatStructure.finalSetFormat?.tiebreakSet?.tiebreakTo || 10;
  }

  if (inTiebreak) {
    return sf?.tiebreakFormat?.tiebreakTo || 7;
  }

  if (sf?.tiebreakSet) {
    return sf.tiebreakSet.tiebreakTo;
  }

  if (formatStructure.gameFormat?.type === 'CONSECUTIVE') {
    return formatStructure.gameFormat.count;
  }

  return 4;
}

/**
 * Calculate minimum points to complete a set from 0-0
 *
 * For standard tennis set to 6: 6 games × 4 points = 24 points
 * For tiebreak-only set to 11: 11 points
 * For timed sets: undefined (clock-based)
 */
export function getMinPointsToSetCompletion(
  setFormat: SetFormatStructure | undefined,
  gameFormat?: GameFormatStructure,
): number | undefined {
  if (!setFormat) return undefined;
  if (setFormat.timed) return undefined;

  if (setFormat.tiebreakSet) {
    return setFormat.tiebreakSet.tiebreakTo;
  }

  const setTo = setFormat.setTo || 6;
  const gamePointsTo = gameFormat?.type === 'CONSECUTIVE' ? gameFormat.count || 3 : 4;

  return setTo * gamePointsTo;
}

/**
 * Calculate minimum total points to complete an entire match from 0-0
 *
 * Returns undefined if any set is timed (no deterministic point count)
 */
export function getMinPointsToMatchCompletion(formatStructure: FormatStructure): number | undefined {
  const setPoints = getMinPointsToSetCompletion(formatStructure.setFormat, formatStructure.gameFormat);
  if (setPoints === undefined) return undefined;

  const setsNeeded = formatStructure.exactly ? formatStructure.exactly : Math.ceil((formatStructure.bestOf || 3) / 2);

  return setPoints * setsNeeded;
}

/**
 * Determine whether a format involves countable points
 * (vs timed segments where points are goals/baskets/etc.)
 */
export function hasCountablePoints(formatStructure: FormatStructure): boolean {
  if (formatStructure.setFormat?.timed) return false;
  if (formatStructure.simplified) return false;
  return true;
}
