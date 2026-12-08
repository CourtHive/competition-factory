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

/** An award written as text that names no number, and where in the definition it is. */
export type UnreadableAward = { path: string; value: string };

type Member = [path: string, member: unknown];

// the members of a position value that hold an award, or a definition of one
const AWARD_MEMBERS = ['value', 'v', 'won', 'lost'];

const firstUnreadable = (members: Member[]): UnreadableAward | undefined => {
  for (const [path, member] of members) {
    const unreadable = unreadableAward(member, path);
    if (unreadable) return unreadable;
  }
  return undefined;
};

// the entries of a member keyed by level or by draw size: each is an award, or a definition of one
const keyed = (member: unknown, path: string): Member[] =>
  isObject(member) ? Object.entries(member).map(([key, entry]) => [`${path}.${key}`, entry]) : [];

/**
 * The first award in a position value that is text naming no number (`'abc'`, `''`, `'40 points'`), or undefined when
 * every award can be read. Such an award is a mistake in the policy, not a position left without points: read as "no
 * award" it would score the position on per-win points, or on nothing, and say nothing.
 *
 * Only what holds an award is read: a flight number, a draw size of the list form, `threshold` and `requireWin` are
 * not awards. A level or flight that names nothing (`null`, or absent) is unnamed, which is a definition's to leave.
 */
export function unreadableAward(definition: unknown, path: string): UnreadableAward | undefined {
  if (typeof definition === 'string') {
    return awardNumber(definition) === undefined ? { path, value: definition } : undefined;
  }
  if (Array.isArray(definition))
    return firstUnreadable(definition.map((member, index) => [`${path}[${index}]`, member]));
  if (!isObject(definition)) return undefined;

  const { level, flights, f, drawSizes } = definition;
  // a list is read as a list of awards; a flight entry's `f` is its flight number and the list form's `drawSizes` are
  // sizes, so neither is read unless it is the collection of awards it can also be
  const listed = (member: unknown) => (Array.isArray(member) ? member : undefined);
  return firstUnreadable([
    ...AWARD_MEMBERS.map((key): Member => [`${path}.${key}`, definition[key]]),
    [`${path}.level`, listed(level)],
    ...keyed(level, `${path}.level`),
    [`${path}.flights`, listed(flights)],
    [`${path}.f`, listed(f)],
    ...keyed(drawSizes, `${path}.drawSizes`),
  ]);
}

/** The first unreadable award of a ranking policy's award profiles, by the path a policy author would follow. */
export function unreadablePolicyAward(awardProfiles: unknown): UnreadableAward | undefined {
  if (!Array.isArray(awardProfiles)) return undefined;
  const members = awardProfiles.flatMap((awardProfile, index) =>
    // each is a record of position values, keyed by finishing position, round or group order
    ['finishingPositionRanges', 'finishingRound', 'groupOrderPoints'].flatMap((attribute) =>
      keyed(isObject(awardProfile) ? awardProfile[attribute] : undefined, `awardProfiles[${index}].${attribute}`),
    ),
  );
  return firstUnreadable(members);
}
