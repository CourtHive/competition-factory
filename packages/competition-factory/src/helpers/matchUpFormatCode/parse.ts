import type { RotatingPartnerScoreContract } from '@Types/rotatingPartnerScoring';
import { parseOvertimeFormat, type OvertimeFormat } from './overtimeFormat';
import { parseCombinedPointFormat } from './combinedPointFormat';
import { isConvertableInteger } from '@Tools/numeric';
import { isString } from '@Tools/objects';
import { hasNumberedSetSection, supportsNumberedSets, supportsNumberedSegment } from './numberedSets';
import { stringify } from './stringify';

// constants
import {
  SET,
  NOAD,
  TIMED,
  MATCH_ROOTS,
  sectionTypes,
  CONSECUTIVE,
  TRADITIONAL,
} from '@Constants/matchUpFormatConstants';

type TiebreakFormat = {
  tiebreakTo: number;
  modifier?: string;
  NoAD?: boolean;
  invalid?: boolean;
};

export type SetFormat = {
  tiebreakFormat?: TiebreakFormat;
  tiebreakSet?: TiebreakFormat;
  tiebreakAt?: number;
  noTiebreak?: boolean;
  modifier?: string;
  minutes?: number;
  timed?: boolean;
  based?: string;
  NoAD?: boolean;
  setTo?: number;
  winBy?: number;
  outs?: number;
  /** a shootout of this many rounds, entered as a tally: only ever the final set (`-F:SO5`) */
  shootout?: number;
} & (
  | RotatingPartnerScoreContract
  | { combinedPointTotal?: undefined; tieResolution?: undefined; winningMargin?: undefined }
);

type SetFormatResult = SetFormat | undefined | false;

type GameFormat =
  | {
      type: 'CONSECUTIVE';
      count: number;
      deuceAfter?: number;
    }
  | {
      type: 'TRADITIONAL';
      deuceAfter?: number;
    };

export type ParsedFormat = {
  matchRoot?: string; // only included when NOT 'SET' (backward compat)
  aggregate?: boolean; // only included when true (match-level A mod)
  matchMods?: string[]; // raw unknown modifiers for forward compat
  numberedSetFormats?: Record<number, SetFormat>;
  finalSetFormat?: SetFormat;
  overtimeFormat?: OvertimeFormat;
  simplified?: boolean;
  exactly?: number;
  setFormat?: SetFormat;
  bestOf?: number;
  gameFormat?: GameFormat; // for -G: section
  matchUpConstraint?: { timed?: boolean; minutes?: number }; // for -M: section
};

/**
 * A matchUpFormat code, parsed — or `undefined` when the code is not WELL-FORMED.
 *
 * ── parse refuses what isValid refuses ──
 *
 * The parser read what it recognised and ignored the rest, so `SET3-S:6/TB7;DROP` and a trailing space
 * parsed as `SET3-S:6/TB7`, `@6.5` became a tiebreak at 6.5, `SET5-S:6/TB7-F:S:6` silently lost its
 * invalid final section, and `SET1-S:6/TB7-F:TB10` kept a final set the match never plays — while
 * `isValidMatchUpFormat` refused every one of them. Fifteen modules call `parse` without asking
 * `isValid` first, so a malformed stored format was quietly reinterpreted (validator debate G7/G10).
 *
 * Well-formed means: the code parses, and — once the equivalent spellings below are rewritten — it is
 * exactly the canonical string `stringify` produces. The equivalent spellings say the same thing:
 *
 * - a redundant `@N` equal to `setTo` (`S:6/TB7@6` is `S:6/TB7`);
 * - an explicit `WB2`, the default margin of a set with no tiebreak (`S:5WB2` is `S:5`);
 * - `SET1X` for `SET1` — exactly one set is best of one;
 * - a final-set section identical to the set section (`SET3-S:6-F:6` is `SET3-S:6`);
 * - a games-based timed set's `G` suffix (`T10G` is `T10`);
 * - a `-G:TN` section, the default traditional game, with no deuce count (`SET3-S:6/TB7-G:TN` is `SET3-S:6/TB7`).
 *
 * An equivalent spelling parses to the same object as its canonical form: the redundant final set, the
 * timed `G` and the default game format are not kept.
 *
 * Section order is the documented canonical one. The verdict is cached per code string, so the hot path
 * pays the round trip once per distinct code.
 */
const wellFormed = new Map<string, boolean>();

export function parse(matchUpFormatCode: string): (ParsedFormat & { setFormat: SetFormat }) | undefined;
export function parse(matchUpFormatCode: string): ParsedFormat | undefined {
  if (hasNumberedSetSection(matchUpFormatCode)) return parseNumberedMatch(matchUpFormatCode);
  const parsed = canonicalObject(parseLenient(matchUpFormatCode));
  if (!parsed) return undefined;
  let isWellFormed = wellFormed.get(matchUpFormatCode);
  if (isWellFormed === undefined) {
    isWellFormed = canonicalSpelling(matchUpFormatCode) === stringify(parsed);
    wellFormed.set(matchUpFormatCode, isWellFormed);
  }
  return isWellFormed ? parsed : undefined;
}

/** Parse the contiguous ordinal sections with the same strict segment codec as ordinary sets.
 * Validate their positions before removing redundant overrides or folding the last ordinal into -F.
 */
function parseNumberedMatch(code: string): ParsedFormat | undefined {
  const [head, ordinary, ...sections] = code.split('-');
  if (!/^SET[1-9]\d*$/.test(head) || !ordinary?.startsWith('S:')) return undefined;
  const n = Number(head.slice(3));
  const overrides: Record<number, SetFormat> = {};
  let previous = 1;
  let index = 0;
  for (; index < sections.length; index++) {
    const ordinal = /^S([1-9]\d*):(.+)$/.exec(sections[index]);
    if (!ordinal) break;
    const number = Number(ordinal[1]);
    if (number <= previous || number > n) return undefined;
    const segment = parse('SET1-S:' + ordinal[2])?.setFormat;
    if (!segment || !supportsNumberedSegment(segment)) return undefined;
    overrides[number] = segment;
    previous = number;
  }
  const tail = sections.slice(index);
  if (!index || tail.some((section) => /^S\d/.test(section))) return undefined;
  const parsed = parse([head, ordinary, ...tail].join('-'));
  if (!parsed || !supportsNumberedSets(parsed) || !supportsNumberedSegment(parsed.setFormat)) return undefined;
  if (parsed.finalSetFormat && !supportsNumberedSegment(parsed.finalSetFormat)) return undefined;
  const last = overrides[n];
  if (last) {
    // parse may already have omitted an explicit -F identical to the default.
    if (
      tail.some((section) => section.startsWith('F:')) &&
      !sameSegment(last, parsed.finalSetFormat ?? parsed.setFormat)
    )
      return undefined;
    if (!sameSegment(last, parsed.setFormat)) parsed.finalSetFormat = last;
    delete overrides[n];
  }
  for (const [key, segment] of Object.entries(overrides))
    if (sameSegment(segment, parsed.setFormat)) delete overrides[Number(key)];
  if (Object.keys(overrides).length) parsed.numberedSetFormats = overrides;
  return parsed;
}

/** The parsed object without what an equivalent spelling adds: a final set like the set, a timed `G`, a default game. */
function canonicalObject(parsed?: ParsedFormat): ParsedFormat | undefined {
  if (!parsed) return undefined;
  for (const segment of [parsed.setFormat, parsed.finalSetFormat, parsed.overtimeFormat?.setFormat])
    if (segment?.based === 'G') delete segment.based;
  if (!parsed.overtimeFormat && parsed.finalSetFormat && sameSegment(parsed.finalSetFormat, parsed.setFormat))
    delete parsed.finalSetFormat;
  if (parsed.gameFormat?.type === TRADITIONAL && !parsed.gameFormat.deuceAfter) delete parsed.gameFormat;
  return parsed;
}

function sameSegment(a: object, b: object | undefined): boolean {
  const sorted = (value: unknown): unknown =>
    value && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value)
            .sort(([x], [y]) => x.localeCompare(y))
            .map(([key, entry]) => [key, sorted(entry)]),
        )
      : value;
  return JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
}

/** Strip only a timed set's games-basis `G` suffix (`T10G` → `T10`), never a `-G:` section key. */
function normalizeTimedBasisG(code: string): string {
  return code.replaceAll(/T(\d+)G(?=\/TB|@|-|$)/g, 'T$1');
}

/** The code with every equivalent spelling rewritten to its canonical form — see `parse`. */
function canonicalSpelling(code: string): string {
  const [head, ...sections] = normalizeTimedBasisG(code).split('-');
  const canonicalHead = head.replace(/^([A-Z]+)1X(A?)$/, '$11$2');
  const rewritten = sections.map((section) => {
    const match = /^([SF]:|O:(?:[1-9]\d*|U)(?:X)?(?:SD)?\/)(.*)$/.exec(section);
    if (!match) return section;
    let value = match[2].replace(/^(\d+)((?:NOAD)?)WB2(?=$|\/)/, '$1$2');
    const redundantAt = /^(\d+)(.*\/TB\d+(?:NOAD)?)@(\d+)$/.exec(value);
    if (redundantAt && redundantAt[1] === redundantAt[3]) value = redundantAt[1] + redundantAt[2];
    return `${match[1]}${value}`;
  });
  const hasOvertime = rewritten.some((section) => section.startsWith('O:'));
  const setSection = rewritten.find((section) => section.startsWith('S:'));
  const kept = rewritten.filter(
    (section) =>
      section !== 'G:TN' && !(section.startsWith('F:') && !hasOvertime && section.slice(2) === setSection?.slice(2)),
  );
  return [canonicalHead, ...kept].join('-');
}

function parseLenient(matchUpFormatCode: string): ParsedFormat | undefined {
  if (isString(matchUpFormatCode)) {
    const type =
      (matchUpFormatCode.startsWith('T') && TIMED) ||
      (MATCH_ROOTS.some((root) => matchUpFormatCode.startsWith(root)) && SET) ||
      '';

    if (type === TIMED) {
      const setFormat = parseTimedSet(matchUpFormatCode);
      const parsedFormat = {
        simplified: true,
        setFormat,
        bestOf: 1,
      };
      if (setFormat) return parsedFormat;
    }
    if (type === SET) return parseMatchFormat(matchUpFormatCode);
  }

  return undefined;
}

// Parse the head token (e.g., "SET7XA", "HAL2A", "QTR4A")
function parseMatchSpec(head: string):
  | {
      matchRoot: string;
      count: number;
      exactly: boolean;
      aggregate: boolean;
      matchMods: string[];
    }
  | undefined {
  // Find which root prefix matches
  const matchRoot = MATCH_ROOTS.find((root) => head.startsWith(root));
  if (!matchRoot) return undefined;

  const rest = head.slice(matchRoot.length);
  const match = /^(\d+)([A-Z]*)$/.exec(rest);
  if (!match) return undefined;

  const count = getNumber(match[1]);
  if (!count) return undefined;

  const modString = match[2];
  let exactly = false;
  let aggregate = false;
  const matchMods: string[] = [];

  for (const ch of modString) {
    if (ch === 'X') {
      exactly = true;
    } else if (ch === 'A') {
      aggregate = true;
    } else {
      matchMods.push(ch);
    }
  }

  return { matchRoot, count, exactly, aggregate, matchMods };
}

/**
 * `value` split into a non-empty base and a trailing `{digits}D`, as `[base, digits]`: what `/^(.+?)(\d+D)$/` captured
 * (the lazy base keeps every trailing digit but the first character in the suffix), in linear time.
 *
 * WHY: that regex is quadratic (CodeQL #170): 100k characters of a matchUpFormat cost ~4.3 s.
 */
export function splitDeuceSuffix(value: string): [string, string] | undefined {
  if (!value.endsWith('D')) return undefined;
  let start = value.length - 1;
  while (start > 1 && value.charCodeAt(start - 1) >= 48 && value.charCodeAt(start - 1) <= 57) start -= 1;
  // at least one digit, and at least one character of base before them
  if (start === value.length - 1 || start < 1) return undefined;
  return [value.slice(0, start), value.slice(start, -1)];
}

// Parse -G: section value
function parseGameFormat(value: string): GameFormat | undefined {
  // Match optional deuceSpec suffix: {digits}D
  const deuceMatch = splitDeuceSuffix(value);
  const baseValue = deuceMatch ? deuceMatch[0] : value;
  const deuceAfter = deuceMatch ? Number(deuceMatch[1]) : undefined;

  // Validate deuceAfter if present (must be positive integer)
  if (deuceAfter !== undefined && (deuceAfter < 1 || !Number.isInteger(deuceAfter))) return undefined;

  // TN = traditional tennis/padel
  if (baseValue === 'TN') {
    const result: GameFormat = { type: TRADITIONAL };
    if (deuceAfter) result.deuceAfter = deuceAfter;
    return result;
  }

  // {n}C = consecutive points
  const consMatch = /^([1-9]\d*)C$/.exec(baseValue);
  if (consMatch) {
    const result: GameFormat = { type: CONSECUTIVE, count: Number(consMatch[1]) };
    if (deuceAfter) result.deuceAfter = deuceAfter;
    return result;
  }

  return undefined;
}

// Main parser for SET/HAL/QTR/etc. formats
function parseMatchFormat(formatstring: string): ParsedFormat | undefined {
  const parts = formatstring.split('-');
  const spec = parseMatchSpec(parts[0]);
  if (!spec) return undefined;

  const { matchRoot, count, exactly: isExactly, aggregate, matchMods } = spec;

  // Special case: SET1 and SET1X are both treated as bestOf: 1
  const bestOf = isExactly && count !== 1 ? undefined : count;
  const exactly = isExactly && count !== 1 ? count : undefined;

  // Key-based section dispatch (not positional)
  let setFormat: SetFormatResult;
  let finalSetFormat: SetFormatResult;
  let overtimeFormat: OvertimeFormat | undefined;
  let gameFormat: GameFormat | undefined;
  let matchUpConstraint: { timed: boolean; minutes: number } | undefined;
  let sCount = 0;
  let fCount = 0;
  let gCount = 0;
  let mCount = 0;
  let oCount = 0;

  const sectionState = {
    setFormat,
    finalSetFormat,
    overtimeFormat,
    gameFormat,
    matchUpConstraint,
    sCount,
    fCount,
    gCount,
    mCount,
    oCount,
  };

  for (let i = 1; i < parts.length; i++) {
    const parsed = parseSectionPart(parts[i], sectionState);
    if (!parsed) return undefined;
  }

  ({ setFormat, finalSetFormat, overtimeFormat, gameFormat, matchUpConstraint } = sectionState);

  return buildParsedFormat({
    // a set section that failed to parse is `false`: read as absent, as it was
    setFormat: setFormat || undefined,
    finalSetFormat: finalSetFormat || undefined,
    overtimeFormat,
    gameFormat,
    matchUpConstraint,
    matchRoot,
    aggregate,
    matchMods,
    bestOf,
    exactly,
  });
}

type SectionState = Pick<ParsedFormat, 'gameFormat' | 'overtimeFormat'> & {
  setFormat: SetFormatResult;
  finalSetFormat: SetFormatResult;
  matchUpConstraint?: ReturnType<typeof parseMatchUpConstraint>;
  sCount: number;
  fCount: number;
  gCount: number;
  mCount: number;
  oCount: number;
};

function parseSectionPart(part: string, state: SectionState): boolean {
  const colonIdx = part.indexOf(':');
  if (colonIdx < 0) return false;

  const key = part.slice(0, colonIdx);
  const value = part.slice(colonIdx + 1);

  if (!(key in sectionTypes)) return false;

  if (key === 'S') {
    state.sCount++;
    if (state.sCount > 1) return false;
    state.setFormat = parseSetFormatString(part, value);
  } else if (key === 'F') {
    state.fCount++;
    if (state.fCount > 1) return false;
    state.finalSetFormat = parseSetFormatString(part, value);
  } else if (key === 'O') {
    state.oCount++;
    if (state.oCount > 1) return false;
    state.overtimeFormat = parseOvertimeFormat(value, (segment) => parseSetFormatString(`S:${segment}`, segment));
    if (!state.overtimeFormat) return false;
  } else if (key === 'G') {
    state.gCount++;
    if (state.gCount > 1) return false;
    state.gameFormat = parseGameFormat(value);
    if (!state.gameFormat) return false;
  } else if (key === 'M') {
    state.mCount++;
    if (state.mCount > 1) return false;
    state.matchUpConstraint = parseMatchUpConstraint(value);
    if (!state.matchUpConstraint) return false;
  }

  return true;
}

/** A parsed code's pieces, before they are checked against each other. */
type ParsedFormatParts = {
  setFormat?: SetFormat;
  finalSetFormat?: SetFormat;
  overtimeFormat?: OvertimeFormat;
  gameFormat?: GameFormat;
  matchUpConstraint?: ReturnType<typeof parseMatchUpConstraint>;
  matchRoot: string;
  aggregate: boolean;
  matchMods: string[];
  bestOf?: number;
  exactly?: number;
};

function buildParsedFormat({
  setFormat,
  finalSetFormat,
  overtimeFormat,
  gameFormat,
  matchUpConstraint,
  matchRoot,
  aggregate,
  matchMods,
  bestOf,
  exactly,
}: ParsedFormatParts): ParsedFormat | undefined {
  if (finalSetFormat?.combinedPointTotal) return undefined;
  // a shootout decides a level overtime: only as -F:, and only after -O:
  if (setFormat?.shootout || overtimeFormat?.setFormat?.shootout) return undefined;
  if (finalSetFormat?.shootout && !(aggregate && overtimeFormat)) return undefined;
  if (overtimeFormat && (!aggregate || (overtimeFormat.count === 'unlimited' && finalSetFormat))) return undefined;
  if (
    setFormat?.combinedPointTotal &&
    (matchRoot !== SET ||
      bestOf !== 1 ||
      exactly ||
      aggregate ||
      matchMods.length ||
      finalSetFormat ||
      gameFormat ||
      matchUpConstraint)
  )
    return undefined;
  // Any best-of count is a format: best of seven is table tennis's, best of nine is played too. This
  // capped it below six, with no reason to refuse a best of seven or nine. Exactly N
  // is a format on every root and every kind of set; it required a timed set on SET only.
  if (!bestOf && !exactly) return undefined;

  const validFinalSet = !finalSetFormat || finalSetFormat;
  const validSetsFormat = setFormat;

  if (!validSetsFormat || !validFinalSet) return undefined;

  // Built without `definedAttributes`, which reads the engine's deep-copy setting from global state: a format is
  // parsed by score entry with no engine at all (`competition-factory/score-entry-state`). The two agree: a
  // parsed setFormat holds no `undefined`, `null` or `''` at any depth, so the deep and shallow forms of
  // `definedAttributes` both returned exactly these keys, in this order (measured 2026-11-19 over every format code in
  // the factory's source and docs, 377 that parse).
  const result: ParsedFormat = { setFormat };
  if (isPresent(exactly)) result.exactly = exactly;
  if (isPresent(bestOf)) result.bestOf = bestOf;

  if (matchRoot !== SET) result.matchRoot = matchRoot;
  if (aggregate) result.aggregate = true;
  if (matchMods.length > 0) result.matchMods = matchMods;
  if (finalSetFormat) result.finalSetFormat = finalSetFormat;
  if (overtimeFormat) result.overtimeFormat = overtimeFormat;
  if (gameFormat) result.gameFormat = gameFormat;
  if (matchUpConstraint) result.matchUpConstraint = matchUpConstraint;

  return result;
}

function parseSetFormatString(formatstring: string, setFormatString: string): SetFormatResult {
  if (setFormatString.startsWith('SO')) return parseShootoutSet(setFormatString);
  if (setFormatString.startsWith('P')) return parseCombinedPointFormat(setFormatString);
  if (setFormatString.startsWith('TB')) {
    return parseTiebreakSetFormat(setFormatString);
  }

  if (setFormatString.startsWith('O')) {
    return parseOutsBasedSet(setFormatString);
  }

  if (setFormatString.startsWith('T')) {
    return parseTimedSet(setFormatString);
  }

  return parseStandardSetFormat(formatstring, setFormatString);
}

function parseTiebreakSetFormat(setFormatString: string): SetFormatResult {
  const tiebreakSet = parseTiebreakFormat(setFormatString);
  if (tiebreakSet === false) return false;
  return typeof tiebreakSet === 'object' ? { tiebreakSet } : undefined;
}

function parseShootoutSet(setFormatString: string): SetFormatResult {
  const match = /^SO([1-9]\d*)$/.exec(setFormatString);
  return match ? { shootout: Number(match[1]) } : undefined;
}

function parseOutsBasedSet(setFormatString: string): SetFormatResult {
  const match = /^O([1-9]\d*)$/.exec(setFormatString);
  if (!match) return undefined;
  return { outs: Number(match[1]) };
}

function parseStandardSetFormat(formatstring: string, setFormatString: string): SetFormat | false {
  // Modifier tail: optional NOAD (alpha) followed by optional WB<digit+> (win-by override),
  // anchored by '/', '@', or end-of-string so unknown trailing tokens fall through to existing
  // validation. Canonical ordering is NOAD before WB; WB-then-NOAD is rejected.
  const parts = /^[FS]:(\d+)([A-Za-z]*?)(WB(\d+))?(?=[/@]|$)/.exec(formatstring);
  const NoAD = (parts && isNoAD(parts[2])) || false;
  const validNoAD = !parts?.[2] || NoAD;
  const setTo = parts ? getNumber(parts[1]) : undefined;
  const winByRaw = parts?.[4];
  const winBy = winByRaw ? getNumber(winByRaw) : undefined;
  const validWinBy = winBy === undefined || winBy >= 1;

  const tiebreakAtValue = parseTiebreakAt(setFormatString);
  const validTiebreakAt = tiebreakAtValue !== false;
  const tiebreakAt = (validTiebreakAt && tiebreakAtValue) || setTo;

  const tiebreakFormat = parseTiebreakFormat(setFormatString.split('/')[1]);
  const validTiebreak = tiebreakFormat !== false;

  if (!setTo || !validNoAD || !validTiebreak || !validTiebreakAt || !validWinBy) return false;

  // WB only meaningful when there is no tiebreak — reject conflicting combos
  if (winBy !== undefined && tiebreakFormat) return false;

  return buildSetFormatResult(setTo, NoAD, tiebreakFormat, tiebreakAt, winBy);
}

function buildSetFormatResult(
  setTo: number,
  NoAD: boolean,
  tiebreakFormat: TiebreakFormat | undefined,
  tiebreakAt: number | undefined,
  winBy: number | undefined,
): SetFormat {
  const result: SetFormat = { setTo };
  if (NoAD) result.NoAD = true;

  if (tiebreakFormat) {
    result.tiebreakFormat = tiebreakFormat;
    result.tiebreakAt = tiebreakAt;
  } else {
    result.noTiebreak = true;
    // winBy stored only when it differs from the noTiebreak default (advantage set, win-by 2)
    if (winBy !== undefined && winBy !== 2) result.winBy = winBy;
  }

  return result;
}

function parseTiebreakAt(setFormatString: string, expectNumber?: true): number | false | undefined;
function parseTiebreakAt(setFormatString: string, expectNumber: false): string | false | undefined;
function parseTiebreakAt(setFormatString: string, expectNumber: boolean = true) {
  const tiebreakAtValue = setFormatString?.indexOf('@') > 0 && setFormatString.split('@');
  if (tiebreakAtValue) {
    const tiebreakAt = expectNumber ? getNumber(tiebreakAtValue[1]) : tiebreakAtValue[1];
    return tiebreakAt || false;
  }

  return undefined;
}

function parseTiebreakFormat(formatstring: string): TiebreakFormat | undefined | false {
  if (!formatstring) return undefined;
  if (!formatstring.startsWith('TB')) return false;

  return parseTiebreakDetails(formatstring);
}

function parseTiebreakDetails(formatstring: string): TiebreakFormat | false {
  const modifier = parseTiebreakAt(formatstring, false);
  const parts = /^TB(\d+)([A-Za-z]*)/.exec(formatstring);
  const tiebreakToString = parts?.[1];
  const NoAD = parts && isNoAD(parts[2]);
  const validNoAD = !parts?.[2] || NoAD;
  const tiebreakTo = getNumber(tiebreakToString);

  if (!tiebreakTo || !validNoAD) return false;

  const result: TiebreakFormat = { tiebreakTo };

  // a number after `@` is a standard set's tiebreakAt, read by the caller; anything else is a modifier
  if (typeof modifier === 'string' && !isConvertableInteger(modifier)) {
    if (!isModifierName(modifier)) return false;
    result.modifier = modifier;
  }

  // NOTE: NoAD in tiebreaks is a NON-STANDARD EXTENSION for recreational use.
  // Official TODS only defines NoAD for game-level scoring (no deuce/advantage).
  // Standard tennis tiebreaks always require win-by-2 (e.g., 10-8, 11-9, 12-10).
  // NoAD in tiebreaks changes winBy from 2 to 1 (first to tiebreakTo wins).
  // This is not recognized by ITF, ATP, WTA, or USTA official formats.
  if (NoAD) result.NoAD = true;

  return result;
}

function parseTimedSet(formatstring: string): SetFormat | undefined {
  const timestring = formatstring.slice(1);

  // Parse T{minutes}[P|G][/TB{n}]
  // Examples: T10, T10P/TB1, T10G/TB1
  const parts = /^(\d+)([PG])?(?:\/TB(\d+))?(@[A-Z]+)?$/.exec(timestring);
  const minutes = getNumber(parts?.[1]);
  if (!minutes) return;

  const setFormat: SetFormat = { timed: true, minutes };

  // Parse scoring method (P, G, or A)
  const scoringMethod = parts?.[2];
  if (scoringMethod === 'P') {
    setFormat.based = 'P';
  } else if (scoringMethod === 'G') {
    setFormat.based = 'G';
  }
  // If no suffix, leave 'based' undefined (games is default)

  // Parse set-level tiebreak (if present)
  // A timed set level at time plays this tiebreak
  const setTiebreakTo = parts?.[3];
  if (setTiebreakTo) {
    const tiebreakToNumber = getNumber(setTiebreakTo);
    if (tiebreakToNumber) {
      setFormat.tiebreakFormat = { tiebreakTo: tiebreakToNumber };
    }
  }

  // Handle legacy modifiers (backward compatibility)
  const legacyModifier = parts?.[4];
  const validModifier = [undefined, 'P', 'G', ''].includes(legacyModifier);
  if (legacyModifier && !validModifier) {
    const modifier = /^(\d+)([PGA])?(?:\/TB\d+)?(@)([A-Z]+)$/.exec(timestring)?.[4];
    if (modifier && !isModifierName(modifier)) return undefined;
    if (modifier) {
      setFormat.modifier = modifier;
      return setFormat;
    }
    return;
  }

  // Keep 'based' for backward compatibility
  if (legacyModifier) setFormat.based = legacyModifier;

  return setFormat;
}

function parseMatchUpConstraint(value: string): { timed: boolean; minutes: number } | undefined {
  const match = /^T(\d+)$/.exec(value);
  if (!match) return undefined;
  const minutes = getNumber(match[1]);
  if (!minutes) return undefined;
  return { timed: true, minutes };
}

/**
 * A modifier is a name of upper-case letters, and `NOAD` is not part of one. The engine
 * switches rally scoring on for `modifier === 'RALLY'` only, so a modifier it cannot read is a format
 * silently scored another way: `@rally` scored side-out, and `@R_1` was kept as written. `NOAD` is
 * written BEFORE the modifier (`TB11NOAD@RALLY`); after it, `TB11@RALLYNOAD` was read as a modifier named
 * `RALLYNOAD`, scored side-out AND won by two — both of its meanings lost — while parse and isValid
 * accepted it (validator debate G8).
 */
function isModifierName(modifier: string): boolean {
  return /^[A-Z]+$/.test(modifier) && !modifier.includes('NOAD');
}

function isNoAD(formatstring: string) {
  return formatstring?.includes(NOAD);
}

/** a number in a code is a whole number a reader can hold exactly: at most 2^53 - 1 (spec § 2 rule 4); else 0, refused */
function getNumber(formatstring: string | undefined) {
  const num = Number(formatstring);
  return Number.isSafeInteger(num) ? num : 0;
}

/** the values `definedAttributes` kept: anything but `undefined`, `null` and `''` */
function isPresent(value: unknown): boolean {
  return value !== undefined && value !== null && value !== '';
}
