/**
 * Field readers for `map`/`filter` callbacks. Each returns the field's own type for the object it is given, and
 * `undefined` for no object, so a caller reads exactly what the object declares.
 */
type With<K extends string> = { [P in K]?: unknown };

/** `filter(Boolean)` that narrows: keeps the truthy values, typed without `undefined` / `null` */
export const isPresent = <T>(value: T): value is NonNullable<T> => Boolean(value);

export const getParticipantId = <T extends With<'participantId'>>(o?: T): T['participantId'] => o?.participantId;
export const getDrawPosition = <T extends With<'drawPosition'>>(o?: T): T['drawPosition'] => o?.drawPosition;
export const getEntryStatus = <T extends With<'entryStatus'>>(o?: T): T['entryStatus'] => o?.entryStatus;
export const getMatchUpId = <T extends With<'matchUpId'>>(o?: T): T['matchUpId'] => o?.matchUpId;
export const getDrawId = <T extends With<'drawId'>>(o?: T): T['drawId'] => o?.drawId;

/** the ids present, in order; an object without one is left out */
export const getMatchUpIds = <T extends With<'matchUpId'>>(o: T[] = []) =>
  o.map((item) => item?.matchUpId).filter(isPresent) as NonNullable<T['matchUpId']>[];
export const getParticipantIds = <T extends With<'participantId'>>(o: T[] = []) =>
  o.map((item) => item?.participantId).filter(isPresent) as NonNullable<T['participantId']>[];
