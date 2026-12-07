import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { ownArray } from '@Tools/plainRecord';
import { unique } from '@Tools/arrays';

// constants and types
import { DOUBLES_EVENT, SINGLES_EVENT, TEAM_EVENT } from '@Constants/eventConstants';
import { RANKING, RATING, SCALE, SEEDING } from '@Constants/scaleConstants';
import { PARTICIPANT } from '@Constants/attributeConstants';
import type { Participant } from '@Types/tournamentTypes';
import { SUCCESS } from '@Constants/resultConstants';
import { ResultType } from '@Types/factoryTypes';

export type ScaleType = {
  scaleName: string;
  scaleDate?: string;
  /** the scale item's value: a number, or a provider's own shape */
  scaleValue: unknown;
};

/**
 * Scale entries for one participant, grouped by event type.
 *
 * **Each event type holds an ARRAY with one entry per distinct `scaleName`** —
 * a participant may carry WTN and UTR and NTRP simultaneously. Within a single
 * `scaleName` the entry is the latest value (see `latestScaleItem` below), so
 * "current" is resolved for you; across scale names nothing is.
 *
 * **The array has no canonical order, and never will.** The set of rating and
 * ranking scales is open — any number of scales, from any number of bodies,
 * including ones not yet invented — so there is no position to assign. Entries
 * land in first-appearance order across the participant's `timeItems`, which is
 * an artefact of iteration and not a contract.
 *
 * So **address entries by `scaleName`, never by position**:
 *
 * ```ts
 * // WRONG — [0] is only WTN while WTN is the sole scale present
 * const wtn = ratings.SINGLES[0].scaleValue.wtnRating;
 *
 * // RIGHT — see getDetailsWTN for this pattern in use
 * const entry = ratings.SINGLES?.find(({ scaleName }) => scaleName === WTN);
 * ```
 *
 * Note that `scaleName` may carry a modifier suffix (`WTN.<modifier>`), built
 * below from the `itemType` segments — match accordingly where modifiers are in
 * play.
 *
 * This type previously declared a single `ScaleType` per event type while the
 * implementation built arrays, so anything typed against it read `undefined`.
 */
export type ScalesType = {
  [SINGLES_EVENT]?: ScaleType[];
  [DOUBLES_EVENT]?: ScaleType[];
  [TEAM_EVENT]?: ScaleType[];
};

type ScaleTypes = {
  seedings: ScalesType;
  rankings: ScalesType;
  ratings: ScalesType;
  success?: boolean;
};

/** reads only the participant's scale timeItems */
export function getScaleValues(params: { participant: Partial<Participant> }): ResultType & {
  seedings?: ScalesType;
  rankings?: ScalesType;
  ratings?: ScalesType;
} {
  const paramCheck = checkRequiredParameters(params, [{ [PARTICIPANT]: true }]);
  if (paramCheck.error) return paramCheck;

  const scaleItems = params.participant.timeItems?.filter(
    ({ itemType }) => itemType?.startsWith(SCALE) && [RANKING, RATING, SEEDING].includes(itemType.split('.')[1]),
  );
  const scales: ScaleTypes = { ratings: {}, rankings: {}, seedings: {} };

  if (scaleItems?.length) {
    // An item without createdAt ranks as the oldest, as in participantScaleItem: any dated item wins,
    // and an undated item is current only when no dated one exists.
    const createdTime = (createdAt?: string | Date) => (createdAt ? new Date(createdAt).getTime() : 0);
    const latestScaleItem = (scaleType: string | undefined) =>
      scaleItems
        .filter((timeItem) => timeItem?.itemType === scaleType)
        .sort((a, b) => createdTime(a.createdAt) - createdTime(b.createdAt))
        .pop();

    const itemTypes = unique(scaleItems.map(({ itemType }) => itemType));

    for (const itemType of itemTypes) {
      const scaleItem = latestScaleItem(itemType);
      if (scaleItem) {
        const [, type, format, ...nameSegments] = scaleItem.itemType!.split('.'); // filtered by its SCALE prefix

        // every segment after the format is part of the name: scales differing in a later segment stay distinct
        const namedScale = nameSegments.join('.');

        const scaleType = (type === SEEDING && 'seedings') || (type === RANKING && 'rankings') || 'ratings';

        // the format is a record value and the maps are returned as built: see ownArray
        ownArray(scales[scaleType], format).push({
          scaleValue: scaleItem.itemValue,
          scaleDate: scaleItem.itemDate as string | undefined, // the date string the scale setters store
          scaleName: namedScale,
        });
      }
    }
  }

  return { ...SUCCESS, ...scales };
}
