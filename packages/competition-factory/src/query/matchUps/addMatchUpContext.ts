import { withPointsInTiebreakFields } from '@Helpers/matchUpFormatCode/setRules/tiebreakSetShape';
import { unresolvedCollectionChoice, choiceMatchUpType } from '@Helpers/matchUpTypeOptions';
import { isCompletedCombinedPointTie } from '@Scoring/analysis/isCompletedCombinedPointTie';
import { getMatchUpCompetitiveProfile } from '@Query/matchUp/getMatchUpCompetitiveProfile';
import { getCheckedInParticipantIds } from '@Query/matchUp/getCheckedInParticipantIds';
import { getMatchUpScheduleDetails } from '@Query/matchUp/getMatchUpScheduleDetails';
import { isMatchUpEventType } from '@Helpers/matchUpEventTypes/isMatchUpEventType';
import { resolveTieFormat } from '@Query/hierarchical/tieFormats/resolveTieFormat';
import { finalSetGoverns } from '@Helpers/matchUpFormatCode/aggregateDecider';
import { governingSetFormat } from '@Helpers/matchUpFormatCode/numberedSets';
import { getCachedParticipantLookup } from '@Query/matchUps/hydrationCache';
import { projectExitReceiptSides } from '@Query/matchUps/exitReceiptSides';
import { getCollectionAssignment } from './getCollectionAssignment';
import { getOrderedDrawPositions } from './getOrderedDrawPositions';
import { normalizeTeamPresentation } from '@Validators/teamColors';
import { getMatchUpType } from '@Query/matchUp/getMatchUpType';
import { definedAttributes } from '@Tools/definedAttributes';
import { findParticipant } from '@Acquire/findParticipant';
import { parse } from '@Helpers/matchUpFormatCode/parse';
import { attributeFilter } from '@Tools/attributeFilter';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { isConvertableInteger } from '@Tools/math';
import { extractDate } from '@Tools/dateTime';
import { competitionNow } from '@Tools/clock';
import { unique } from '@Tools/arrays';
import { getSide } from './getSide';
import {
  resolveParticipantTemplate,
  stripCheckInAttribution,
  strippedParticipant,
} from '@Query/participants/participantPrivacy';

// constants and types
import type { ResolvedScheduleTiming } from '@Query/extensions/matchUpFormatTiming/getScheduleTiming';
import type { CollectionDefinition, MatchUp, Set as SetType, HydratedMatchUpSchedule } from '@Types/tournamentTypes';
import type { HydratedMatchUp, HydratedParticipant, HydratedSide } from '@Types/hydrated';
import type { RoundNamingProfile } from '@Query/matchUps/getRoundContextProfile';
import type { HydrationCache } from '@Query/matchUps/hydrationCache';
import { POLICY_TYPE_PARTICIPANT } from '@Constants/policyConstants';
import type { AttributeFilterTemplate } from '@Types/policyShapes';
import type { FilteredAttributes } from '@Tools/attributeFilter';
import { QUALIFYING } from '@Constants/drawDefinitionConstants';
import type { EventPublishStatus } from '@Types/factoryTypes';
import { isEmbargoed } from '@Query/publishing/isEmbargoed';
import { DISPLAY } from '@Constants/extensionConstants';
import { BYE } from '@Constants/matchUpStatusConstants';
import { SINGLES } from '@Constants/matchUpTypes';

type DisplayValue = { teamPresentation?: unknown } | undefined;
import { TEAM } from '@Constants/eventConstants';
import { isMixed } from '@Validators/isMixed';
import {
  Participant,
  Tournament,
  Event,
  Structure,
  DrawDefinition,
  SeedAssignment,
  PositionAssignment,
  TieFormat,
} from '@Types/tournamentTypes';
import {
  ContextContent,
  ContextProfile,
  ParticipantMap,
  PolicyDefinitions,
  RoundProfile,
  ScheduleVisibilityFilters,
} from '@Types/factoryTypes';

type AddMatchUpContextArgs = {
  /** a line's dual's tieFormat, as the dual resolved it: what a line without its own resolves through */
  dualTieFormat?: TieFormat;
  scheduleVisibilityFilters?: ScheduleVisibilityFilters;
  additionalContext?: { [key: string]: any };
  positionAssignments: PositionAssignment[];
  tournamentParticipants?: Participant[];
  seedAssignments?: SeedAssignment[];
  appliedPolicies?: PolicyDefinitions;
  context?: { [key: string]: any };
  participantMap?: ParticipantMap;
  scheduleTiming?: ResolvedScheduleTiming;
  contextContent?: ContextContent;
  sourceDrawPositionRanges?: any;
  contextProfile?: ContextProfile;
  hydrationCache?: HydrationCache;
  hydrateParticipants?: boolean;
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  initialRoundOfPlay?: number;
  tieDrawPositions?: number[];
  drawPositionsRanges?: any;
  isCollectionBye?: boolean;
  usePublishState?: boolean;
  afterRecoveryTimes?: boolean;
  /** the stored matchUp to hydrate: it names neither its draw nor its event, which come with it */
  matchUp: MatchUp;
  roundNamingProfile?: RoundNamingProfile;
  scoringActive?: boolean;
  isRoundRobin?: boolean;
  matchUpTieId?: string;
  structure: Structure;
  publishStatus?: any;
  sideLineUps?: any[];
  roundProfile?: RoundProfile;
  event?: Event;
};

function applyEmbargoFilter({
  publishStatus,
  drawDefinition,
  structure,
  matchUp,
  schedule,
}: {
  publishStatus?: EventPublishStatus;
  drawDefinition?: DrawDefinition;
  structure: Structure;
  matchUp: MatchUp;
  schedule?: HydratedMatchUpSchedule;
}) {
  if (!publishStatus || !drawDefinition?.drawId || !structure?.structureId) return schedule;

  const structDetail = publishStatus?.drawDetails?.[drawDefinition.drawId]?.structureDetails?.[structure.structureId];
  if (!structDetail) return schedule;

  const rn = matchUp.roundNumber;
  if (!isConvertableInteger(rn)) return schedule;

  const roundDetail = structDetail.scheduledRounds?.[rn!];
  if (roundDetail && isEmbargoed(roundDetail, competitionNow())) {
    // Embargo hides the time/court but the match still appears on its date (its
    // existence-on-date is already implied by the date-grouped order of play).
    // Preserve ONLY the date so date filtering / grouping still works — in NATIVE
    // there is no timeItem fallback, so zeroing the whole schedule made embargoed
    // rounds vanish from the published OoP. All time/court/venue detail is stripped.
    const scheduledDate = schedule?.scheduledDate || (schedule?.scheduledTime && extractDate(schedule.scheduledTime));
    return scheduledDate ? { scheduledDate } : undefined;
  }

  return schedule;
}

// The hydrated `schedule` already has publish-state redactions applied (embargo +
// scheduleVisibilityFilters). Take it as authoritative and pull ONLY the source-side first-class
// fields the hydrator doesn't produce (calledAt / scoredTime). A blind `{ ...sourceSchedule,
// ...schedule }` spread leaked redacted placement fields in NATIVE, where `sourceSchedule` is the
// full first-class schedule (in LEGACY it's undefined, so it never did).
function mergeSourceScheduleFields(schedule: HydratedMatchUpSchedule | undefined, sourceSchedule: MatchUp['schedule']) {
  if (!schedule) return schedule;
  const merged = { ...schedule };
  for (const key of ['calledAt', 'scoredTime'] as const) {
    if (sourceSchedule?.[key] !== undefined && merged[key] === undefined) merged[key] = sourceSchedule[key];
  }
  return merged;
}

function resolveProcessCodes({
  matchUp,
  collectionDefinition,
  structure,
  drawDefinition,
  event,
  tournamentRecord,
}: {
  matchUp: MatchUp;
  collectionDefinition?: CollectionDefinition;
  structure: Structure;
  drawDefinition?: DrawDefinition;
  event?: Event;
  tournamentRecord?: Tournament;
}) {
  return (
    (matchUp.processCodes?.length && matchUp.processCodes) ||
    (collectionDefinition?.processCodes?.length && collectionDefinition?.processCodes) ||
    (structure?.processCodes?.length && structure?.processCodes) ||
    (drawDefinition?.processCodes?.length && drawDefinition?.processCodes) ||
    (event?.processCodes?.length && event?.processCodes) ||
    tournamentRecord?.processCodes
  );
}

export function addMatchUpContext({
  scheduleVisibilityFilters,
  sourceDrawPositionRanges,
  tournamentParticipants,
  positionAssignments,
  drawPositionsRanges,
  hydrateParticipants,
  afterRecoveryTimes,
  initialRoundOfPlay,
  additionalContext,
  roundNamingProfile,
  tournamentRecord,
  tieDrawPositions,
  appliedPolicies,
  isCollectionBye,
  seedAssignments,
  usePublishState,
  hydrationCache,
  participantMap,
  contextContent,
  scheduleTiming,
  contextProfile,
  drawDefinition,
  publishStatus,
  scoringActive,
  matchUpTieId,
  isRoundRobin,
  roundProfile,
  sideLineUps,
  structure,
  context,
  matchUp,
  event,
  dualTieFormat,
}: AddMatchUpContextArgs) {
  additionalContext = additionalContext ?? {};
  // a line resolves its tieFormat through its dual: its own, else the dual's (which already fell back to the structure,
  // the draw and the event), so a tieFormat set on the dual reaches its lines
  const ownTieFormat = !!(matchUp.tieFormat ?? matchUp.tieFormatId);
  const throughDual = !!matchUpTieId && !ownTieFormat && !!dualTieFormat;
  const tieFormat = throughDual
    ? dualTieFormat
    : resolveTieFormat({
        drawDefinition,
        structure,
        matchUp,
        event,
      })?.tieFormat;

  const { roundOffset, structureId, structureName, stage, stageSequence } = structure;
  const { drawId, drawName, drawType } = drawDefinition ?? {};
  const collectionDefinitions = tieFormat?.collectionDefinitions;
  const collectionDefinition = matchUp.collectionId
    ? collectionDefinitions?.find(
        (definition: CollectionDefinition) => definition.collectionId === matchUp.collectionId,
      )
    : undefined;

  // a line without a collection format falls back along the same chain as any matchUp: structure, draw, event
  const matchUpFormat = matchUp.collectionId
    ? (collectionDefinition?.matchUpFormat ??
      structure?.matchUpFormat ??
      drawDefinition?.matchUpFormat ??
      event?.matchUpFormat)
    : (matchUp.matchUpFormat ?? structure?.matchUpFormat ?? drawDefinition?.matchUpFormat ?? event?.matchUpFormat);

  const unresolvedChoice = unresolvedCollectionChoice(collectionDefinition);
  const matchUpType = choiceMatchUpType(
    collectionDefinition,
    matchUp.matchUpType ||
      collectionDefinition?.matchUpType ||
      structure?.matchUpType ||
      drawDefinition?.matchUpType ||
      (isMatchUpEventType(TEAM)(event?.eventType) ? undefined : event?.eventType),
  );

  const matchUpStatus = isCollectionBye ? BYE : matchUp.matchUpStatus;
  let { schedule, endDate } = getMatchUpScheduleDetails({
    scheduleVisibilityFilters,
    afterRecoveryTimes,
    tournamentRecord,
    usePublishState,
    hydrationCache,
    scheduleTiming,
    drawDefinition,
    matchUpFormat,
    publishStatus,
    matchUpType,
    // the schedule read declares a hydrated matchUp: the stored one is read with the draw and the event beside it
    matchUp: matchUp as HydratedMatchUp,
    event,
  });

  if (usePublishState && schedule) {
    schedule = applyEmbargoFilter({
      publishStatus,
      drawDefinition,
      structure,
      matchUp,
      schedule,
    });
  }

  const drawPositions: number[] = tieDrawPositions ?? matchUp.drawPositions ?? [];
  const { collectionPosition, collectionId, roundPosition } = matchUp;
  const roundNumber = matchUp.roundNumber ?? additionalContext.roundNumber;

  const collectionAssignmentDetail = collectionId
    ? getCollectionAssignment({
        participantTemplate: resolveParticipantTemplate(appliedPolicies?.[POLICY_TYPE_PARTICIPANT]?.participant),
        tournamentParticipants,
        positionAssignments,
        collectionPosition,
        unresolvedChoice,
        hydrationCache,
        participantMap,
        drawDefinition,
        drawPositions,
        collectionId,
        sideLineUps,
        matchUpType,
      })
    : undefined;

  const roundName = roundNamingProfile?.[roundNumber]?.roundName || additionalContext.roundName;
  const abbreviatedRoundName =
    roundNamingProfile?.[roundNumber]?.abbreviatedRoundName || additionalContext.abbreviatedRoundName;
  const feedRound = roundProfile?.[roundNumber]?.feedRound;
  // Whether a drawPosition is RESERVED here for the arrival, which `feedRound` alone does not say.
  // See `getRoundMatchUps` and `documentation/docs/concepts/draw-positions.md` § 4 / § 4a.
  const hasFedDrawPosition = roundProfile?.[roundNumber]?.hasFedDrawPosition;
  const preFeedRound = roundProfile?.[roundNumber]?.preFeedRound;
  const roundFactor = roundProfile?.[roundNumber]?.roundFactor;

  const drawPositionsRoundRanges = drawPositionsRanges?.[roundNumber];
  const drawPositionsRange = roundPosition ? drawPositionsRoundRanges?.[roundPosition] : undefined;
  const sourceDrawPositionRoundRanges = sourceDrawPositionRanges?.[roundNumber];

  // if part of a tie matchUp and collectionDefinition has a category definition, prioritize
  const matchUpCategory = collectionDefinition?.category
    ? {
        ...context?.category,
        ...collectionDefinition.category,
      }
    : (context?.category ?? event?.category);

  const processCodes = resolveProcessCodes({
    matchUp,
    collectionDefinition,
    structure,
    drawDefinition,
    event,
    tournamentRecord,
  });

  const competitiveProfile =
    contextProfile?.withCompetitiveness &&
    getMatchUpCompetitiveProfile({
      policyDefinitions: contextContent?.policies,
      tournamentRecord,
      drawDefinition,
      structure,
      matchUp,
      event,
    });

  // necessry for SINGLES/DOUBLES matchUps that are part of TEAM tournaments
  const finishingPositionRange = matchUp.finishingPositionRange ?? additionalContext.finishingPositionRange;

  const roundOfPlay =
    stage !== QUALIFYING && isConvertableInteger(initialRoundOfPlay) && initialRoundOfPlay + (roundNumber || 0);

  // order is important here as Round Robin matchUps already have inContext structureId
  const onlyDefined = (obj: object) => definedAttributes(obj, undefined, true);

  // CODES Phase 2 promoted `matchUp.schedule.*` to first-class. The source
  // matchUp now carries its own `schedule` object, and a naive spread of
  // `makeDeepCopy(matchUp)` would *replace* the hydrated `schedule` (with
  // derived venueName / courtName / venueAbbreviation / isoDateString /
  // milliseconds / time + any embargo/publishStatus filtering applied) —
  // losing all the derived fields whenever the source has a non-empty
  // first-class schedule object.
  //
  // Strip schedule from the source spread and merge it onto the hydrated
  // schedule explicitly. Only the source-side fields the hydrator does
  // not produce (`calledAt`, `scoredTime`) are carried over, by allow-list
  // in `mergeSourceScheduleFields`; everything else comes from the
  // hydrated (redacted) schedule.
  //
  // Also closes a privacy leak in the embargo path: when
  // `applyEmbargoFilter` zeroed the hydrated schedule to undefined, the
  // source schedule used to leak through; now it gets dropped entirely
  // unless something explicitly merged it back in.
  const sourceMatchUp = makeDeepCopy(onlyDefined(matchUp), true, true);
  const sourceSchedule = sourceMatchUp.schedule;
  delete sourceMatchUp.schedule;
  const mergedSchedule = mergeSourceScheduleFields(schedule, sourceSchedule);

  const matchUpWithContext = {
    ...onlyDefined(context ?? {}),
    ...onlyDefined({
      matchUpFormat: matchUpType === TEAM ? undefined : matchUpFormat,
      tieFormat: matchUpType === TEAM ? tieFormat : undefined,
      gender: collectionDefinition?.gender ?? event?.gender,
      endDate: matchUp.endDate ?? endDate,
      discipline: event?.discipline,
      category: matchUpCategory,
      hasFedDrawPosition,
      finishingPositionRange,
      abbreviatedRoundName,
      drawPositionsRange,
      competitiveProfile,
      structureName,
      stageSequence,
      drawPositions,
      matchUpStatus,
      processCodes,
      isRoundRobin,
      matchUpTieId,
      preFeedRound,
      matchUpType,
      roundFactor,
      roundOffset,
      structureId,
      roundNumber,
      roundOfPlay,
      feedRound,
      roundName,
      drawName,
      drawType,
      schedule: mergedSchedule,
      drawId,
      stage,
    }),
    ...sourceMatchUp,
  };
  // a line of a BYE dual is a BYE: the dual carries the BYE, the line is stored TO_BE_PLAYED, and the stored status
  // must not win here as every other stored attribute does
  if (isCollectionBye) matchUpWithContext.matchUpStatus = BYE;

  if (matchUpFormat && matchUp.score?.scoreStringSide1) {
    annotateScoreSets(matchUpWithContext, matchUpFormat);
  }

  if (Array.isArray(drawPositions)) {
    const sides = buildMatchUpSides({
      unresolvedChoice,
      sourceDrawPositionRoundRanges,
      collectionAssignmentDetail,
      positionAssignments,
      seedAssignments,
      drawPositions,
      roundPosition,
      roundProfile,
      roundNumber,
      onlyDefined,
      matchUp,
    });

    Object.assign(matchUpWithContext, makeDeepCopy({ sides }, true, true));
  }

  if (matchUpWithContext.sideExitProvenance) projectExitReceiptSides(matchUpWithContext, structure, drawDefinition);

  if (tournamentParticipants && matchUpWithContext.sides) {
    hydrateSides({
      tournamentParticipants,
      hydrateParticipants,
      hydrationCache,
      positionAssignments,
      appliedPolicies,
      drawDefinition,
      participantMap,
      contextProfile,
      matchUpWithContext,
      event,
    });

    inferMissingMatchUpType(matchUpWithContext, unresolvedChoice);

    inferMatchUpGender({ contextProfile, matchUpWithContext });
  }

  if (matchUpWithContext.tieMatchUps) {
    processTieMatchUps({
      matchUpWithContext,
      abbreviatedRoundName,
      roundNumber,
      roundName,
      drawPositions,
      scheduleVisibilityFilters,
      sourceDrawPositionRanges,
      hydrateParticipants,
      afterRecoveryTimes,
      drawPositionsRanges,
      initialRoundOfPlay,
      roundNamingProfile,
      appliedPolicies,
      usePublishState,
      publishStatus,
      isRoundRobin,
      roundProfile,
      event,
      tournamentParticipants,
      positionAssignments,
      tournamentRecord,
      hydrationCache,
      seedAssignments,
      participantMap,
      contextContent,
      scheduleTiming,
      contextProfile,
      drawDefinition,
      scoringActive,
      structure,
      context,
    });
  }

  const hasParticipants = matchUpWithContext.sides?.filter((side: HydratedSide) => side?.participantId).length === 2;
  const hasNoWinner = !matchUpWithContext.winningSide;
  // A combined-point total that allows a tie can end COMPLETED with no winner (16–16 of SET1-S:P32): finished,
  // not waiting for a score. The same predicate the round-robin tally counts as a drawn result.
  const completedTie = isCompletedCombinedPointTie({
    matchUpStatus: matchUpWithContext.matchUpStatus,
    winningSide: matchUpWithContext.winningSide,
    score: matchUpWithContext.score,
    matchUpFormat,
  });
  const readyToScore = scoringActive && hasParticipants && hasNoWinner && !completedTie;
  Object.assign(matchUpWithContext, { readyToScore, hasContext: true });

  if (hasParticipants) {
    const { allParticipantsCheckedIn, checkedInParticipantIds } = getCheckedInParticipantIds({
      matchUp: matchUpWithContext,
    });

    Object.assign(matchUpWithContext, {
      allParticipantsCheckedIn,
      checkedInParticipantIds,
    });
  }

  // D-PRIV: the fold above reads the log, so the strip must come after it — the derived
  // `checkedInParticipantIds` is unaffected, and only the attester is withheld from the emitted log.
  if (Array.isArray(matchUpWithContext.checkIns)) {
    matchUpWithContext.checkIns = stripCheckInAttribution([matchUpWithContext])?.[0]?.checkIns;
  }

  // `contextProfile.exclude` is not applied here: what this returns is still read (completion, filters, schedule
  // order), so the exclusion is a redaction of the final result. See contextExclusion.ts.

  const presentation = normalizeTeamPresentation(
    (tournamentRecord?.extensions?.find((entry) => entry.name === DISPLAY)?.value as DisplayValue)?.teamPresentation,
  );
  if (presentation) {
    const ids = new Set<string>(
      (matchUpWithContext.sides ?? []).flatMap((side: HydratedSide) => {
        const team =
          side.teamParticipant ?? (side.participant?.participantType === TEAM ? side.participant : undefined);
        return team?.participantId ? [team.participantId] : [];
      }),
    );
    // Presentation styles TEAM identities only: a matchUp exposing none carries none.
    if (ids.size) {
      const teams = Object.fromEntries(Object.entries(presentation.teams ?? {}).filter(([id]) => ids.has(id)));
      matchUpWithContext.teamPresentation = { ...presentation, ...(presentation.teams && { teams }) };
    }
  }
  return matchUpWithContext;
}

export function annotateScoreSets(matchUpWithContext: Pick<MatchUp, 'score'>, matchUpFormat: string) {
  const parsedFormat = parse(matchUpFormat);
  const { bestOf, finalSetFormat, setFormat } = parsedFormat ?? {};
  if (!parsedFormat?.numberedSetFormats && !finalSetFormat?.tiebreakSet && !setFormat?.tiebreakSet && !setFormat?.timed)
    return;

  // a score can carry only its strings (an imported timed or tiebreak result): there are no sets to annotate
  if (!Array.isArray(matchUpWithContext.score?.sets)) return;

  matchUpWithContext.score.sets = matchUpWithContext.score.sets
    .sort((a, b) => Number(a.setNumber) - Number(b.setNumber))
    .map((set: SetType & { timed?: boolean; tiebreakSet?: boolean }, i: number) => {
      // the set's own number: a record with a gap (a decider stored as set 5 after sets 1 and 2) read the decider
      // as set 3 by position and annotated it with the ordinary format
      const setNumber = set.setNumber ?? i + 1;
      const isDecidingSet = finalSetGoverns(parsedFormat, setNumber, setNumber === bestOf);
      const currentSetFormat = governingSetFormat(parsedFormat, setNumber, isDecidingSet);
      const isTiebreakOnly = currentSetFormat?.tiebreakSet && !currentSetFormat?.timed;
      const isTimed = currentSetFormat?.timed;

      if (isTiebreakOnly) {
        // A set that carried its points in the game fields loses them to the 1-0 marker below unless
        // they move first — measured 2026-10-02: a `[10-8]` read back as `1-0` with no points anywhere
        set = withPointsInTiebreakFields(set, currentSetFormat);
        set.tiebreakSet = true;
        if (([1, 2] as (number | undefined)[]).includes(set.winningSide)) {
          set.side1Score = set.winningSide === 1 ? 1 : 0;
          set.side2Score = set.winningSide === 2 ? 1 : 0;
        }
      } else if (isTimed) {
        set.timed = true;
      }

      return set;
    });
}

export function buildMatchUpSides({
  unresolvedChoice = false,
  sourceDrawPositionRoundRanges,
  collectionAssignmentDetail,
  assignmentsByPosition = undefined as Map<number, PositionAssignment> | undefined,
  positionAssignments,
  seedAssignments,
  drawPositions,
  roundPosition,
  roundProfile,
  roundNumber,
  onlyDefined,
  matchUp,
}: {
  unresolvedChoice?: boolean;
  /** the source structure's drawPosition ranges for this round, by column position */
  sourceDrawPositionRoundRanges?: Record<number, string | undefined>;
  collectionAssignmentDetail?: ReturnType<typeof getCollectionAssignment>;
  assignmentsByPosition?: Map<number, PositionAssignment>;
  positionAssignments: PositionAssignment[];
  seedAssignments?: SeedAssignment[];
  drawPositions: number[];
  roundPosition?: number;
  roundProfile?: RoundProfile;
  roundNumber?: number;
  onlyDefined: (side: HydratedSide) => HydratedSide;
  matchUp: Pick<MatchUp, 'sides'>;
}) {
  const { orderedDrawPositions, displayOrder } = getOrderedDrawPositions({
    drawPositions,
    roundProfile,
    roundNumber,
  });

  // `participantFed` / `participantAdvanced` describe a RESERVED SLOT, not a participant — the
  // name is older than the distinction. A round can order its sides like a feed round and still
  // reserve nothing: `DOUBLE_ELIMINATION`'s Main final marked an empty side 1 `participantFed` for
  // a slot that does not exist. Read `hasFedDrawPosition`, not `feedRound`.
  const hasFedDrawPosition = roundNumber === undefined ? undefined : roundProfile?.[roundNumber]?.hasFedDrawPosition;
  const reversedDisplayOrder = displayOrder[0] !== orderedDrawPositions[0];

  const sideDrawPositions = orderedDrawPositions.concat(undefined, undefined).slice(0, 2);

  return sideDrawPositions.map((drawPosition, index) => {
    const sideNumber = index + 1;
    const displaySideNumber = reversedDisplayOrder ? 3 - sideNumber : sideNumber;

    const side = getSide({
      ...collectionAssignmentDetail,
      assignmentsByPosition,
      positionAssignments,
      hasFedDrawPosition,
      displaySideNumber,
      seedAssignments,
      drawPosition,
      sideNumber,
    });

    const existingSide = matchUp.sides?.find((existing) => existing.sideNumber === sideNumber);
    const columnPosition = roundPosition ? (roundPosition - 1) * 2 + index + 1 : undefined;
    const sourceDrawPositionRange = columnPosition ? sourceDrawPositionRoundRanges?.[columnPosition] : undefined;

    const resolvedSide = { sourceDrawPositionRange, ...existingSide, ...side };
    // A SIDE WITH NO TEAM SHOWS NO LINE-UP. A dual side's stored `lineUp` is its team's; a record can hold one on a side
    // whose team has left (written before a departing team took its line-up with it), and read here it named that
    // team's players on an empty side, and its lines resolved them. Read only: the record is not changed
    if (!resolvedSide.participantId && resolvedSide.lineUp) delete resolvedSide.lineUp;
    if (unresolvedChoice) {
      delete resolvedSide.participantId;
      delete resolvedSide.participant;
      delete resolvedSide.individualParticipants;
    }
    return onlyDefined(resolvedSide);
  });
}

type SideHydrationArgs = Pick<
  AddMatchUpContextArgs,
  | 'hydrateParticipants'
  | 'hydrationCache'
  | 'positionAssignments'
  | 'appliedPolicies'
  | 'drawDefinition'
  | 'contextProfile'
  | 'event'
> & { tournamentParticipants: Participant[] };

function hydrateSides({
  tournamentParticipants,
  hydrateParticipants,
  hydrationCache,
  positionAssignments,
  appliedPolicies,
  drawDefinition,
  participantMap,
  contextProfile,
  matchUpWithContext,
  event,
}: SideHydrationArgs & { participantMap?: ParticipantMap; matchUpWithContext: HydratedMatchUp }) {
  const participantTemplate = resolveParticipantTemplate(appliedPolicies?.[POLICY_TYPE_PARTICIPANT]?.participant);
  // A privacy policy carries a SEPARATE `individualParticipants` sub-template, which may be stricter
  // than the top-level one. Judging nested individuals by the top-level template is invisible while
  // the two happen to be identical — as they are in POLICY_PRIVACY_DEFAULT — and silently wrong the
  // moment a provider tightens one of them.
  // `individualParticipants: true` has been resolved to the pair's own template, so each individual shows what the
  // pair's template allows; a list names no attributes of an individual, so each individual is emitted with none
  const individualsTemplate = participantTemplate?.individualParticipants as AttributeFilterTemplate | undefined;
  const filterWith = (template?: AttributeFilterTemplate) => (participantId: string) => {
    const participant = participantMap?.[participantId]?.participant;
    return participant && attributeFilter({ template, source: participant });
  };
  const getMappedParticipant = filterWith(participantTemplate);
  const getMappedIndividual = filterWith(individualsTemplate);

  (matchUpWithContext.sides ?? []).filter(Boolean).forEach((side) => {
    hydrateSideParticipant({
      side,
      getMappedParticipant,
      tournamentParticipants,
      hydrateParticipants,
      hydrationCache,
      positionAssignments,
      appliedPolicies,
      drawDefinition,
      contextProfile,
      event,
    });

    // A policy that names no `individualParticipants` sub-template denies the attribute outright —
    // `attributeFilter` copies only what it names — so nothing may be attached here either.
    const individualsDenied = !!participantTemplate && !individualsTemplate;

    if (
      side?.participant?.individualParticipantIds?.length &&
      !side.participant.individualParticipants?.length &&
      !individualsDenied
    ) {
      const individualParticipants = side.participant.individualParticipantIds.map((participantId) => {
        const found =
          getMappedIndividual(participantId) ??
          (tournamentParticipants
            ? findParticipant({
                participantLookup: getCachedParticipantLookup({ hydrationCache, tournamentParticipants }),
                tournamentParticipants,
                internalUse: true,
                contextProfile,
                participantId,
              })
            : undefined);
        const emitted =
          individualsTemplate && found ? attributeFilter({ template: individualsTemplate, source: found }) : found;
        // D-PRIV: attached AFTER the side participant was stripped, and from a different source, so
        // it needs its own strip rather than inheriting one.
        return strippedParticipant(emitted);
      });
      if (hydrateParticipants !== false) Object.assign(side.participant, { individualParticipants });
    }
  });
}

function hydrateSideParticipant({
  side,
  getMappedParticipant,
  tournamentParticipants,
  hydrateParticipants,
  hydrationCache,
  positionAssignments,
  appliedPolicies,
  drawDefinition,
  contextProfile,
  event,
}: SideHydrationArgs & {
  side: HydratedSide;
  getMappedParticipant: (id: string) => FilteredAttributes<HydratedParticipant> | undefined;
}) {
  if (!side.participantId) return;

  // One copy per side. A `participantMap` hit is shared by every matchUp of the read, so it is copied here;
  // `findParticipant` already returns a fresh copy, and copying that again doubled the cost of every side.
  const mappedParticipant = getMappedParticipant(side.participantId);
  const participant = mappedParticipant
    ? makeDeepCopy(mappedParticipant, undefined, true)
    : tournamentParticipants &&
      findParticipant({
        participantLookup: getCachedParticipantLookup({ hydrationCache, tournamentParticipants }),
        policyDefinitions: appliedPolicies,
        participantId: side.participantId,
        tournamentParticipants,
        internalUse: true,
        contextProfile,
      });

  if (!participant) return;

  let entryStatus, entryStage;

  if (drawDefinition?.entries) {
    const entry = drawDefinition.entries.find((entry) => entry.participantId === side.participantId);
    const eEntry = event?.entries?.find((entry) => entry.participantId === side.participantId);
    entryStatus = entry?.entryStatus || eEntry?.entryStatus;
    participant.entryStatus = entryStatus;
    if (entry?.entryStage) {
      entryStage = entry.entryStage;
      participant.entryStage = entryStage;
    }
  }

  let luckyAdvancement: boolean | undefined;
  if (side.drawPosition && positionAssignments) {
    const assignment = positionAssignments.find((a) => a.drawPosition === side.drawPosition);
    if (assignment?.extensions?.some((ext) => ext.name === 'luckyAdvancement')) {
      luckyAdvancement = true;
      participant.luckyAdvancement = true;
    }
  }

  if (hydrateParticipants === false) {
    Object.assign(side, { participant: { entryStage, entryStatus, luckyAdvancement } });
  } else {
    // D-PRIV: a hydrated side carries a whole participant, so a presence attester rides out on every
    // matchUp query — `allTournamentMatchUps` never passes through `getParticipants`, where the
    // participant-side strip lives. Hydration is the one place every emitted matchUp goes through.
    Object.assign(side, { participant: strippedParticipant(participant) });
  }
}

function inferMatchUpGender({
  contextProfile,
  matchUpWithContext,
}: {
  contextProfile?: ContextProfile;
  matchUpWithContext: HydratedMatchUp;
}) {
  const inferGender =
    contextProfile?.inferGender &&
    (!matchUpWithContext.gender || isMixed(matchUpWithContext.gender)) &&
    matchUpWithContext.sides?.length === 2 &&
    matchUpWithContext.matchUpType !== TEAM;

  if (!inferGender) return;

  const sideGenders = matchUpWithContext.sides!.map((side) => {
    if (isMatchUpEventType(SINGLES)(matchUpWithContext.matchUpType)) return side.participant?.person?.sex;

    if (side.participant?.individualParticipants?.length === 2) {
      const pairGenders = unique(
        side.participant.individualParticipants.map((participant) => participant.person?.sex),
      ).filter(Boolean);
      if (pairGenders.length === 1) return pairGenders[0];
    }

    return undefined;
  });
  if (sideGenders.filter(Boolean).length === 2 && unique(sideGenders).length === 1) {
    matchUpWithContext.inferredGender = sideGenders[0];
  }
}

function processTieMatchUps(
  params: Omit<AddMatchUpContextArgs, 'matchUp'> & {
    matchUpWithContext: HydratedMatchUp & { tieMatchUps: HydratedMatchUp[] };
    abbreviatedRoundName?: string;
    roundName?: string;
    roundNumber?: number;
    drawPositions?: number[];
  },
) {
  const { matchUpWithContext } = params;
  const isCollectionBye = matchUpWithContext.matchUpStatus === BYE;
  const lineUps = matchUpWithContext.sides?.map(({ participant, drawPosition, sideNumber, lineUp }) => {
    const teamParticipant = participant?.participantType === TEAM && participant;
    const teamParticipantValues =
      teamParticipant &&
      definedAttributes({
        participantRoleResponsibilities: teamParticipant.participantRoleResponsibilities,
        participantOtherName: teamParticipant.participantOtherName,
        participantName: teamParticipant.participantName,
        participantId: teamParticipant.participantId,
        teamId: teamParticipant.teamId,
        teamColors: teamParticipant.teamColors,
      });

    return {
      teamParticipant: teamParticipantValues,
      drawPosition,
      sideNumber,
      lineUp,
    };
  });

  matchUpWithContext.tieMatchUps = matchUpWithContext.tieMatchUps.map((matchUp) => {
    const matchUpTieId = matchUpWithContext.matchUpId;
    const finishingPositionRange = matchUpWithContext.finishingPositionRange;
    const additionalContext = {
      finishingPositionRange,
      abbreviatedRoundName: params.abbreviatedRoundName,
      roundNumber: params.roundNumber,
      roundName: params.roundName,
    };

    const line = addMatchUpContext({
      dualTieFormat: matchUpWithContext.tieFormat,
      tieDrawPositions: params.drawPositions,
      scheduleVisibilityFilters: params.scheduleVisibilityFilters,
      sourceDrawPositionRanges: params.sourceDrawPositionRanges,
      // a line's sides are participants of the same draw: emitted thin when the dual's are
      hydrateParticipants: params.hydrateParticipants,
      // a line is played by individuals, and their schedule conflicts are judged by its recovery time
      afterRecoveryTimes: params.afterRecoveryTimes,
      sideLineUps: lineUps,
      drawPositionsRanges: params.drawPositionsRanges,
      initialRoundOfPlay: params.initialRoundOfPlay,
      roundNamingProfile: params.roundNamingProfile,
      additionalContext,
      appliedPolicies: params.appliedPolicies,
      isCollectionBye,
      usePublishState: params.usePublishState,
      publishStatus: params.publishStatus,
      matchUpTieId,
      isRoundRobin: params.isRoundRobin,
      roundProfile: params.roundProfile,
      matchUp,
      event: params.event,

      tournamentParticipants: params.tournamentParticipants,
      positionAssignments: params.positionAssignments,
      tournamentRecord: params.tournamentRecord,
      hydrationCache: params.hydrationCache,
      seedAssignments: params.seedAssignments,
      participantMap: params.participantMap,
      contextContent: params.contextContent,
      scheduleTiming: params.scheduleTiming,
      contextProfile: params.contextProfile,
      drawDefinition: params.drawDefinition,
      scoringActive: params.scoringActive,
      structure: params.structure,
      context: params.context,
    });
    // a line is named as its dual: in a round robin, the group (its structureId and structureName) inside the container
    const { structureId, structureName, containerStructureId } = matchUpWithContext;
    return containerStructureId ? Object.assign(line, { structureId, structureName, containerStructureId }) : line;
  });
}

function inferMissingMatchUpType(matchUp: HydratedMatchUp, unresolvedChoice: boolean): void {
  if (unresolvedChoice || matchUp.matchUpType) return undefined;
  const { matchUpType } = getMatchUpType({ matchUp });
  if (matchUpType) Object.assign(matchUp, { matchUpType });
  return undefined;
}
