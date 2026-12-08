import { isObject } from '@Tools/objects';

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

/** A number written as text that names no number, and where in the definition it is. */
export type UnreadableAward = { path: string; value: string };

/** The first unreadable number met while reading, if any: reading goes on, so the result is always whole. */
type Reading = { unreadable?: UnreadableAward };

/** Reads one member of a policy: numbers written as text become numbers; any other value is returned as it is. */
type Reader = (value: unknown, path: string, reading: Reading) => unknown;

const number: Reader = (value, path, reading) => {
  if (typeof value !== 'string') return value;
  const read = awardNumber(value);
  if (read === undefined) reading.unreadable ??= { path, value };
  return read ?? value;
};

const listOf =
  (member: Reader): Reader =>
  (value, path, reading) =>
    Array.isArray(value) ? value.map((entry, index) => member(entry, `${path}[${index}]`, reading)) : value;

const keyedBy =
  (member: Reader): Reader =>
  (value, path, reading) =>
    isObject(value)
      ? Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, member(entry, `${path}.${key}`, reading)]))
      : value;

/** A list read by position or a record read by key, as getTargetElement reads a level-keyed element. */
const byLevel = (member: Reader): Reader => {
  const asList = listOf(member);
  const asRecord = keyedBy(member);
  return (value, path, reading) => (Array.isArray(value) ? asList : asRecord)(value, path, reading);
};

/** An object whose named members are read by their own readers; its other members are kept as they are. */
const fields =
  (readers: Record<string, Reader>): Reader =>
  (value, path, reading) => {
    if (!isObject(value)) return value;
    const read: Record<string, unknown> = { ...value };
    for (const [key, reader] of Object.entries(readers)) {
      if (key in value) read[key] = reader(value[key], `${path}.${key}`, reading);
    }
    return read;
  };

/** A number, or one keyed by level: `{ level: … }`, or the list or record itself (`x.level ?? x` where it is read). */
const levelKeyed = (leaf: Reader): Reader => {
  const levels = byLevel(leaf);
  const wrapped = fields({ level: levels });
  return (value, path, reading) => {
    if (Array.isArray(value)) return levels(value, path, reading);
    if (!isObject(value)) return leaf(value, path, reading);
    return ('level' in value ? wrapped : levels)(value, path, reading);
  };
};

/**
 * A position value (an award). Only what holds an award is read: a flight number, a draw size of the list form,
 * `threshold` and `requireWin` are not awards. A list of flights is a list of awards; a flight entry's `f` is its flight
 * number and the list form's `drawSizes` are sizes, so neither is read unless it is the collection it can also be.
 */
const positionValue: Reader = (value, path, reading) => {
  if (Array.isArray(value)) return listOf(positionValue)(value, path, reading);
  if (!isObject(value)) return number(value, path, reading);
  const awards = listOf(positionValue);
  return fields({
    value: positionValue,
    v: positionValue,
    won: positionValue,
    lost: positionValue,
    level: byLevel(positionValue),
    flights: awards,
    f: awards,
    drawSizes: keyedBy(positionValue),
  })(value, path, reading);
};

const lineValues = fields({ line: listOf(number), limit: number, f: listOf(number) });
const lineOrNumber: Reader = (value, path, reading) => (isObject(value) ? lineValues : number)(value, path, reading);
const perWinDefinition = fields({
  level: byLevel(lineOrNumber),
  line: listOf(number),
  limit: number,
  value: number,
});

const awardProfile = fields({
  finishingPositionRanges: keyedBy(positionValue),
  groupOrderPoints: keyedBy(positionValue),
  finishingRound: keyedBy(positionValue),
  pointsPerWin: levelKeyed(number),
  maxCountableMatches: levelKeyed(number),
  perWinPoints: (value, path, reading) =>
    (Array.isArray(value) ? listOf(perWinDefinition) : perWinDefinition)(value, path, reading),
  bonusPoints: listOf(fields({ value: levelKeyed(number) })),
  tieWinPoints: fields({ rounds: keyedBy(fields({ singles: listOf(number), doubles: listOf(number) })) }),
});

const POLICY_MEMBERS: Record<string, Reader> = {
  awardProfiles: listOf(awardProfile),
  qualityWinProfiles: listOf(fields({ rankingRanges: listOf(fields({ value: levelKeyed(number) })) })),
};

/** The first award in a position value that is text naming no number (`'abc'`, `''`, `'40 points'`), if any. */
export function unreadableAward(definition: unknown, path: string): UnreadableAward | undefined {
  const reading: Reading = {};
  positionValue(definition, path, reading);
  return reading.unreadable;
}

/**
 * A ranking policy with every number it awards read as a number: awards, per-win, capped, bonus, line, tie-win and
 * quality-win values written as text (`'40'`) become the numbers they name. A value written as text that names no
 * number is a mistake in the policy, not a value left unset: read as "no points" it would score on nothing, and say
 * nothing. The first is returned as `unreadable`, with `param` the policy member its path starts in.
 *
 * Members that select what a value applies to (levels, draw sizes, finishing positions, rank ranges) are not read.
 */
export function readRankingPolicyNumbers<P>(policy: P): {
  policy: P;
  unreadable?: UnreadableAward & { param: string };
} {
  if (!isObject(policy)) return { policy };
  const reading: Reading = {};
  const read: Record<string, unknown> = { ...policy };
  for (const [param, reader] of Object.entries(POLICY_MEMBERS)) {
    if (param in policy) read[param] = reader(policy[param], param, reading);
    if (reading.unreadable) return { policy, unreadable: { param, ...reading.unreadable } };
  }
  // the same members, holding numbers where the policy held the text of them: the shape the policy type declares
  return { policy: read as P };
}
