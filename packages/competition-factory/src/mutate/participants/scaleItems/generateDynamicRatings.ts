import { isRatingsPolicy, kOf, resolveRatingsPolicy, tierK } from '@Helpers/ratings/ratingsPolicyRules';
import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { getParticipantScaleItem } from '@Query/participant/getParticipantScaleItem';
import { allTournamentMatchUps } from '@Query/matchUps/getAllTournamentMatchUps';
import { calculateNewRatings } from '@Helpers/ratings/calculateNewRatings';
import { resolveScaleValueNumber } from '@Query/scales/resolveScaleValue';
import { getRatingConvertedToELO } from '@Helpers/ratings/eloConversions';
import { ratedResultOf, RatedResult } from '@Query/scales/ratedResult';
import { allDrawMatchUps } from '@Query/matchUps/getAllDrawMatchUps';
import { matchUpSort } from '@Functions/sorters/matchUpSort';
import { writeRatingBatch } from './addDynamicRatings';
import { findStructure } from '@Acquire/findStructure';
import { plainRecord } from '@Tools/plainRecord';
import { findPolicy } from '@Acquire/findPolicy';

// constants, fixtures and types
import { INVALID_VALUES, MISSING_MATCHUP_IDS, MISSING_VALUE } from '@Constants/errorConditionConstants';
import { ARRAY, ERROR, OF_TYPE, TOURNAMENT_RECORD, VALIDATE } from '@Constants/attributeConstants';
import { completedMatchUpStatuses, WALKOVER } from '@Constants/matchUpStatusConstants';
import { POLICY_RATINGS_DEFAULT } from '@Fixtures/policies/POLICY_RATINGS_DEFAULT';
import type { DrawDefinition, Event, EventTypeUnion, Tournament } from '@Types/tournamentTypes';
import type { ExpectationRule } from '@Helpers/ratings/ratingUpdate';
import ratingsParameters, { type RatingScaleProfiles } from '@Fixtures/ratings/ratingsParameters';
import type { competitionFormat } from '@Types/competitionFormat';
import { POLICY_TYPE_RATINGS } from '@Constants/policyConstants';
import { HydratedMatchUp, HydratedSide } from '@Types/hydrated';
import type { RatingsPolicy } from '@Types/ratingsPolicyTypes';
import { DYNAMIC, RATING } from '@Constants/scaleConstants';
import type { ResultType, ScaleAttributes, ScaleItem } from '@Types/factoryTypes';
import { PAIR } from '@Constants/participantConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { ELO } from '@Constants/ratingConstants';

type DynamicRatingsArgs = {
  tournamentRecord: Tournament;
  matchUpIds: string[];
  /** the matchUps to rate, in context; without them those named by `matchUpIds` are read from the record */
  matchUps?: HydratedMatchUp[];
  drawDefinition?: DrawDefinition;
  ratingsPolicy?: unknown;
  matchesPlayed?: Record<string, number>;
  ratingType?: string;
  refreshDynamic?: boolean;
  convertToELO?: boolean;
  asDynamic?: boolean;
  updateParticipantRatings?: boolean;
  removePriorValues?: boolean;
};
/** The call's parameters as given: the required ones are checked when the method runs, so no value is assumed here. */
type DynamicRatingsParams = { [K in keyof DynamicRatingsArgs]?: unknown };
type ParticipantRatingSource = {
  participantId: string;
  tournamentRecord: Tournament;
  sourceAccessor?: string;
  outputScaleName: string;
  ratingType: string;
  sourceDynamicScaleAttributes: ScaleAttributes;
};

/**
 * Rates `matchUps` (or those named by `matchUpIds`) in draw order — stage, structure sequence, round, position (see
 * `matchUpSort`) — carrying each rating forward to the next matchUp. The caller's `matchUps` array is not reordered.
 *
 * The write contract (RATINGS-103):
 * - every `matchesPlayed` count must be a finite non-negative integer; otherwise nothing is computed or written
 * - with `updateParticipantRatings`, the values are written once, after every matchUp has been rated, and all or
 *   nothing: a write that fails leaves the record as it was and its error is returned
 * - `processedMatchUpIds` are the matchUps the run admitted (a WALKOVER a policy EXCLUDEs is not admitted);
 *   `ratedMatchUpIds` are those whose result actually moved ratings (not, e.g., a DOUBLE_WALKOVER). Only a rated
 *   matchUp adds to a player's career count for a MATCHES_PLAYED K
 */
export function generateDynamicRatings(
  params: DynamicRatingsParams,
  priorRatings?: Readonly<Record<string, ScaleItem>>,
): ResultType & {
  /** each rated participant's new scale item, by participantId */
  modifiedScaleValues?: Record<string, ScaleItem>;
  processedMatchUpIds?: string[];
  ratedMatchUpIds?: string[];
  ratingsPolicyNames?: string[];
  sourceRatingType?: string;
  outputScaleName?: string;
  ratingType?: string;
} {
  const paramsCheck = checkRequiredParameters(params, [
    { [TOURNAMENT_RECORD]: true },
    { matchUpIds: true, [OF_TYPE]: ARRAY, [ERROR]: MISSING_MATCHUP_IDS },
    { ratingType: false, [VALIDATE]: (value: string) => (ratingsParameters as RatingScaleProfiles)[value] },
  ]);

  if (paramsCheck.error) return paramsCheck;

  const {
    updateParticipantRatings, // modify tournamentRecord.participants with new scaleItems
    removePriorValues = true, // remove prior scaleItems for the same scaleName
    tournamentRecord,
    ratingType = ELO, // default to ELO when not provided
    convertToELO, // when true, convert initial ratings to ELO and stay in ELO space
    refreshDynamic, // ignore previously calculated values
    ratingsPolicy, // a RatingsPolicy, ahead of one attached to the event or tournament and the default
    matchesPlayed, // { [participantId]: career matches played before this run }, for a MATCHES_PLAYED K
    drawDefinition,
    matchUpIds, // matchUpIds to process for ratings when params.matchUps not provided
    asDynamic, // when true, return dynamic scaleName; otherwise return ratingType
    matchUps: suppliedMatchUps, // the matchUps to rate, in place of those named by matchUpIds
    // the required parameters are checked above; the others are read as the types above describe them
  } = params as DynamicRatingsArgs;

  // a passed policy is checked before anything is computed or written: `{}` or a name is refused, not read
  if (ratingsPolicy !== undefined && !(isRatingsPolicy as (value: unknown) => value is RatingsPolicy)(ratingsPolicy)) {
    return {
      error: INVALID_VALUES,
      info:
        typeof ratingsPolicy === 'string'
          ? `ratingsPolicy: '${ratingsPolicy}' is a preset name, which selects nothing; pass the ratings policy object`
          : 'ratingsPolicy: a ratings policy needs expectation, k and actual',
    };
  }

  const sourceRatingParameter = (ratingsParameters as RatingScaleProfiles)[ratingType]!;
  const isEloNative = convertToELO && ratingType !== ELO;
  const computeRatingType = isEloNative ? ELO : ratingType;
  const computeParameter = (ratingsParameters as RatingScaleProfiles)[computeRatingType]!;
  const sourceAccessor = sourceRatingParameter.accessor;
  const accessor = computeParameter.accessor; // undefined for ELO (plain numbers)

  // keyed by participantId from records: "__proto__" must be an ordinary key (CodeQL #249, #251)
  const modifiedScaleValues: Record<string, ScaleItem> = Object.create(null);

  // a copy: the run sorts into draw order, and the caller's array is theirs
  const matchUps: HydratedMatchUp[] = [
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a falsy value falls through, as before
    ...((suppliedMatchUps ||
      (refreshDynamic && // when { refreshDynamic: true } use allDrawMatchUps
        allDrawMatchUps({
          drawDefinition,
          tournamentRecord,
          inContext: true,
          matchUpFilters: { matchUpStatuses: completedMatchUpStatuses },
        }).matchUps) ||
      allTournamentMatchUps({
        matchUpFilters: { matchUpIds, matchUpStatuses: completedMatchUpStatuses },
        tournamentRecord,
        inContext: true,
      }).matchUps) ??
      []),
  ];

  const dynamicScaleName = `${computeRatingType}.${DYNAMIC}`;
  const outputScaleName = asDynamic ? dynamicScaleName : computeRatingType;

  matchUps.sort(matchUpSort);

  // a passed policy, then one attached to the event or tournament, then the competitionFormat's, then the default
  const policyOf = (matchUp: HydratedMatchUp): RatingsPolicy | undefined => {
    if (ratingsPolicy) return ratingsPolicy;
    const event = tournamentRecord.events?.find(({ eventId }) => eventId === matchUp.eventId);
    const { policy } = findPolicy({ tournamentRecord, event, policyType: POLICY_TYPE_RATINGS });
    // an attached policy that is not a complete ratings policy resolves nothing and is refused below
    if (policy) return isRatingsPolicy(policy) ? policy : undefined;
    const selected = competitionFormatOf(event, matchUp)?.ratingsPolicy;
    if (selected === undefined) return POLICY_RATINGS_DEFAULT[POLICY_TYPE_RATINGS];
    return resolveRatingsPolicy(selected);
  };
  const withPolicies = matchUps.map((matchUp) => ({ matchUp, policy: policyOf(matchUp) }));
  const unresolved = withPolicies.find(({ policy }) => !policy);
  if (unresolved) return unresolvedPolicyRefusal(tournamentRecord, unresolved.matchUp);
  const rated = (withPolicies as { matchUp: HydratedMatchUp; policy: RatingsPolicy }[]).filter(
    ({ matchUp, policy }) => !(matchUp.matchUpStatus === WALKOVER && policy.walkovers === 'EXCLUDE'),
  );

  // a MATCHES_PLAYED K reads each player's career count, which only the caller holds: refuse before any write
  const invalidCounts = invalidCareerCounts(matchesPlayed);
  if (invalidCounts) {
    return { error: INVALID_VALUES, info: `matchesPlayed: not a non-negative integer count for ${invalidCounts}` };
  }
  const careerCounts: Record<string, number> = Object.assign(Object.create(null), matchesPlayed);
  const uncounted = rated
    .filter(({ policy }) => policy.k.rule === 'MATCHES_PLAYED')
    .flatMap(({ matchUp }) => (matchUp.sides ?? []).flatMap(ratedParticipantIds))
    .filter((participantId) => careerCounts[participantId] === undefined);
  if (uncounted.length) {
    return { error: MISSING_VALUE, info: `matchesPlayed: no career count for ${[...new Set(uncounted)].join(', ')}` };
  }

  const ratedMatchUpIds: string[] = [];
  for (const { matchUp, policy } of rated) {
    const { endDate, sides } = matchUp;

    const matchUpType = matchUp.matchUpType as EventTypeUnion;

    const scaleAttributes = {
      eventType: matchUpType,
      scaleName: ratingType, // always read source rating for initial values
      scaleType: RATING,
    };

    const dynamicScaleAttributes = {
      scaleName: dynamicScaleName, // ELO.DYNAMIC when convertToELO, else {ratingType}.DYNAMIC
      eventType: matchUpType,
      scaleType: RATING,
    };

    // When convertToELO, also check for source-scale dynamic values (backward compat)
    const sourceDynamicScaleAttributes = isEloNative
      ? { scaleName: `${ratingType}.${DYNAMIC}`, eventType: matchUpType, scaleType: RATING }
      : undefined;

    const sideParticipantIds: Record<number, string[]> = Object.assign(
      {},
      ...(sides ?? []).map((side: HydratedSide) => side.sideNumber && { [side.sideNumber]: ratedParticipantIds(side) }),
    );

    // Object.assign into a plain object routes a "__proto__" participantId through the prototype setter and drops it
    const scaleItemMap = Object.assign(
      Object.create(null),
      ...Object.values(sideParticipantIds)
        .flat()
        .map(
          (participantId) =>
            // a run carries each rating forward: a later matchUp starts from the value an earlier one produced
            (modifiedScaleValues[participantId] && { [participantId]: modifiedScaleValues[participantId] }) ||
            (!refreshDynamic &&
              priorRatings &&
              Object.hasOwn(priorRatings, participantId) && { [participantId]: priorRatings[participantId] }) ||
            resolveParticipantScaleItem({
              participantId,
              modifiedScaleValues,
              refreshDynamic,
              dynamicScaleAttributes,
              sourceDynamicScaleAttributes,
              scaleAttributes,
              tournamentRecord,
              sourceAccessor,
              outputScaleName,
              ratingType,
              isEloNative,
              accessor,
              matchUpType,
              endDate,
            }),
        ),
    );

    const result = ratedResultOf(matchUp, policy);
    const event = tournamentRecord.events?.find(({ eventId }) => eventId === matchUp.eventId);
    const kOfTier = tierK(policy.kByTier, [event?.eventTier, tournamentRecord.tournamentTier]);
    const kFor = (participantId: string) => kOfTier ?? kOf(policy.k, careerCounts[participantId]);

    const ratingsMoved =
      !!result &&
      updateRatingsForMatchUp({
        expectation: policy.expectation,
        sideParticipantIds,
        computeRatingType,
        outputScaleName,
        scaleItemMap,
        accessor,
        result,
        kFor,
      });

    // a matchUp that moved no rating (a DOUBLE_WALKOVER, a side without a participant) is not a match played
    if (ratingsMoved) {
      ratedMatchUpIds.push(matchUp.matchUpId);
      for (const participantId of Object.values(sideParticipantIds).flat()) {
        if (careerCounts[participantId] !== undefined) careerCounts[participantId] += 1;
      }
    }

    Object.assign(modifiedScaleValues, scaleItemMap);
  }

  const processedMatchUpIds = rated.map(({ matchUp }) => matchUp.matchUpId);
  // the policies the run rated by, so a consumer can say which produced the values
  const ratingsPolicyNames = [...new Set(rated.map(({ policy }) => policy.policyName))];

  const result = {
    ...SUCCESS,
    modifiedScaleValues,
    outputScaleName,
    processedMatchUpIds,
    ratedMatchUpIds,
    ratingsPolicyNames,
    ...(isEloNative && { sourceRatingType: ratingType }),
  };

  // one write, after every matchUp is rated, all or nothing
  if (updateParticipantRatings) {
    const written = writeRatingBatch({ tournamentRecord, modifiedScaleValues, removePriorValues }, true);
    if (written.error) return written;
  }

  // handed over in place once nothing writes into it any more (see plainRecord)
  plainRecord(modifiedScaleValues);
  return result;
}

/** The participantIds whose `matchesPlayed` count is not a finite non-negative integer, or undefined when all are. */
function invalidCareerCounts(matchesPlayed: unknown): string | undefined {
  if (matchesPlayed === undefined || matchesPlayed === null) return undefined;
  if (!matchesPlayed || typeof matchesPlayed !== 'object' || Array.isArray(matchesPlayed)) {
    return 'matchesPlayed (not an object)';
  }
  const invalid = Object.entries(matchesPlayed)
    .filter(([, count]) => !Number.isInteger(count) || (count as number) < 0)
    .map(([participantId]) => participantId);
  return invalid.length ? invalid.join(', ') : undefined;
}

function resolveParticipantScaleItem({
  participantId,
  modifiedScaleValues,
  refreshDynamic,
  dynamicScaleAttributes,
  sourceDynamicScaleAttributes,
  scaleAttributes,
  tournamentRecord,
  sourceAccessor,
  outputScaleName,
  ratingType,
  isEloNative,
  accessor,
  matchUpType,
  endDate,
}: Omit<ParticipantRatingSource, 'sourceDynamicScaleAttributes'> & {
  sourceDynamicScaleAttributes?: ScaleAttributes;
  scaleAttributes: ScaleAttributes;
  dynamicScaleAttributes: ScaleAttributes;
  modifiedScaleValues: Record<string, ScaleItem>;
  refreshDynamic?: boolean;
  isEloNative?: boolean;
  accessor?: string;
  matchUpType: EventTypeUnion;
  endDate?: string;
}) {
  const existingModifiedScaleValue = modifiedScaleValues[participantId];
  const useDynamic = !refreshDynamic || existingModifiedScaleValue;

  let dynamicScaleItem = useDynamic
    ? getParticipantScaleItem({
        scaleAttributes: dynamicScaleAttributes,
        tournamentRecord,
        participantId,
      }).scaleItem
    : undefined;

  if (!dynamicScaleItem && sourceDynamicScaleAttributes && useDynamic) {
    dynamicScaleItem = resolveSourceDynamicItem({
      sourceDynamicScaleAttributes,
      tournamentRecord,
      participantId,
      sourceAccessor,
      outputScaleName,
      ratingType,
    });
  }

  const scaleItem = getParticipantScaleItem({
    tournamentRecord,
    scaleAttributes,
    participantId,
  }).scaleItem;

  let resolvedScaleItem = dynamicScaleItem ?? scaleItem;
  if (!dynamicScaleItem && scaleItem && isEloNative) {
    // `sourceRating != null` admitted the empty string that real records carry
    // for an unrated player, and `('' - 1) * 3000 / 15` is -200 — an ELO 200
    // points below the declared floor, written back as the participant's rating.
    const sourceRating = resolveScaleValueNumber(scaleItem.scaleValue, {
      accessor: sourceAccessor,
      scaleName: ratingType,
    });
    if (sourceRating !== undefined) {
      resolvedScaleItem = {
        ...scaleItem,
        scaleName: outputScaleName,
        scaleValue: getRatingConvertedToELO({ sourceRatingType: ratingType, sourceRating }),
      };
    }
  }

  const defaultScaleValue = accessor ? { [accessor]: undefined } : undefined;

  return (
    participantId && {
      [participantId]: resolvedScaleItem ?? {
        scaleName: outputScaleName,
        eventType: matchUpType,
        scaleDate: endDate,
        scaleType: RATING,
        scaleValue: defaultScaleValue,
      },
    }
  );
}

function resolveSourceDynamicItem({
  sourceDynamicScaleAttributes,
  tournamentRecord,
  participantId,
  sourceAccessor,
  outputScaleName,
  ratingType,
}: ParticipantRatingSource) {
  const sourceItem = getParticipantScaleItem({
    scaleAttributes: sourceDynamicScaleAttributes,
    tournamentRecord,
    participantId,
  }).scaleItem;

  if (!sourceItem) return undefined;

  const sourceRating = resolveScaleValueNumber(sourceItem.scaleValue, {
    accessor: sourceAccessor,
    scaleName: ratingType,
  });
  if (sourceRating !== undefined) {
    return {
      ...sourceItem,
      scaleName: outputScaleName,
      scaleValue: getRatingConvertedToELO({ sourceRatingType: ratingType, sourceRating }),
    };
  }

  return undefined;
}

/**
 * Who a side's result rates: a pair's two players (published practice: the side is rated as their average and each
 * player moves against it), otherwise the side's participant (an individual, or a team as a unit).
 */
function ratedParticipantIds(side: HydratedSide): string[] {
  const participant = side?.participant;
  if (participant?.participantType === PAIR && participant.individualParticipantIds?.length) {
    return participant.individualParticipantIds;
  }
  return participant?.participantId ? [participant.participantId] : [];
}

type UpdateRatingsForMatchUpArgs = {
  kFor: (participantId: string) => number | undefined;
  sideParticipantIds: Record<number, string[]>;
  scaleItemMap: Record<string, any>;
  expectation: ExpectationRule;
  computeRatingType: string;
  outputScaleName: string;
  result: RatedResult;
  /** the scale value's accessor, absent for ELO's plain numbers */
  accessor?: string;
};

function updateRatingsForMatchUp({
  sideParticipantIds,
  computeRatingType,
  outputScaleName,
  scaleItemMap,
  expectation,
  accessor,
  result,
  kFor,
}: UpdateRatingsForMatchUpArgs): boolean {
  const { winningSide, winnerActual, loserActual, margin, protectLosses, winnerMinimumGain } = result;
  const winnerIds = sideParticipantIds[winningSide] ?? [];
  const loserIds = sideParticipantIds[3 - winningSide] ?? [];
  if (!winnerIds.length || !loserIds.length) return false;

  const { defaultInitialization, decimalsCount = 0 }: Partial<NonNullable<RatingScaleProfiles[string]>> =
    (ratingsParameters as RatingScaleProfiles)[computeRatingType] ?? {};
  const ratingOf = (participantId: string) => {
    const scaleValue = scaleItemMap[participantId]?.scaleValue;
    const value = typeof scaleValue === 'object' ? scaleValue?.[accessor!] : scaleValue;
    // zero is a rating; only a value that does not resolve to a number starts from the scale's default
    return resolveScaleValueNumber(value) ?? defaultInitialization!;
  };
  const sideRating = (ids: string[]) => ids.reduce((sum, id) => sum + ratingOf(id), 0) / ids.length;
  const winnerRating = sideRating(winnerIds);
  const loserRating = sideRating(loserIds);

  // each player moves by their own K against the sides' ratings; one player alone takes the new rating as computed
  const rate = (ids: string[], won: boolean) => {
    for (const participantId of ids) {
      const k = kFor(participantId);
      const { newWinnerRating, newLoserRating } = calculateNewRatings({
        ratingType: computeRatingType,
        winnerMinimumGain,
        protectLosses,
        winnerActual,
        winnerRating,
        loserActual,
        loserRating,
        expectation,
        margin,
        winnerKFactor: k,
        loserKFactor: k,
      });
      const sideBefore = won ? winnerRating : loserRating;
      const newSideRating = (won ? newWinnerRating : newLoserRating) ?? sideBefore;
      const newRating =
        ids.length === 1
          ? newSideRating
          : Number.parseFloat((ratingOf(participantId) + (newSideRating - sideBefore)).toFixed(decimalsCount));
      const scaleValue = scaleItemMap[participantId].scaleValue;
      scaleItemMap[participantId].scaleValue = accessor ? { ...scaleValue, [accessor]: newRating } : newRating;
      scaleItemMap[participantId].scaleName = outputScaleName;
    }
  };
  rate(winnerIds, true);
  rate(loserIds, false);
  return true;
}

/**
 * The refusal for a matchUp whose competitionFormat selects no usable ratings policy. A preset name (which selects
 * nothing: the core holds no presets) is named in `info` and in `context.ratingsPolicy`, with `context.matchUpId`; an
 * incomplete inline policy says so.
 */
function unresolvedPolicyRefusal(tournamentRecord: Tournament, matchUp: HydratedMatchUp): ResultType {
  const event = tournamentRecord.events?.find(({ eventId }) => eventId === matchUp.eventId);
  const { matchUpId } = matchUp;
  if (findPolicy({ tournamentRecord, event, policyType: POLICY_TYPE_RATINGS }).policy) {
    return {
      error: INVALID_VALUES,
      info: `ratingsPolicy: the attached ratings policy needs expectation, k and actual (matchUp ${matchUpId})`,
      context: { matchUpId },
    };
  }
  const selected = competitionFormatOf(event, matchUp)?.ratingsPolicy;
  if (typeof selected === 'string') {
    return {
      error: INVALID_VALUES,
      info: `ratingsPolicy: '${selected}' is a preset name, which selects nothing (matchUp ${matchUpId}); pass the ratings policy object`,
      context: { ratingsPolicy: selected, matchUpId },
    };
  }
  return {
    error: INVALID_VALUES,
    info: `ratingsPolicy: an inline ratings policy needs expectation, k and actual (matchUp ${matchUpId})`,
    context: { matchUpId },
  };
}

/** The competitionFormat a matchUp is played under: its structure's, then its drawDefinition's, then its event's. */
function competitionFormatOf(event: Event | undefined, matchUp: HydratedMatchUp): competitionFormat | undefined {
  const drawDefinition = event?.drawDefinitions?.find(({ drawId }) => drawId === matchUp.drawId);
  const { structure } = drawDefinition ? findStructure({ drawDefinition, structureId: matchUp.structureId }) : {};
  return structure?.competitionFormat ?? drawDefinition?.competitionFormat ?? event?.competitionFormat;
}
