import { includesMatchUpEventType } from '@Helpers/matchUpEventTypes/includesMatchUpEventType';
import { scheduledMatchUpDate } from './matchUp/scheduledMatchUpDate';
import { scheduledMatchUpTime } from './matchUp/scheduledMatchUpTime';
import { matchUpAssignedCourtId } from './matchUp/courtAssignment';
import { matchUpAssignedVenueId } from './matchUp/venueAssignment';
import { extractDate, sameDay } from '@Tools/dateTime';

// constants and types
import type { MatchUp, StageTypeUnion, Structure } from '@Types/tournamentTypes';
import { MatchUpFilters } from '@Types/factoryTypes';
import { HydratedMatchUp } from '@Types/hydrated';

type FilterableMatchUp = MatchUp &
  Partial<
    Pick<
      HydratedMatchUp,
      'drawId' | 'eventId' | 'readyToScore' | 'stage' | 'stageSequence' | 'structureId' | 'tournamentId'
    >
  >;

/** A matchUp's stage and stageSequence are its structure's: hydration copies them, a stored matchUp has neither. */
type StageSource = Pick<Structure, 'stage' | 'stageSequence'>;

type FilterMatchUpsArgs = MatchUpFilters & {
  matchUps: HydratedMatchUp[];
  /**
   * The structure the matchUps are read with. `stages` and `stageSequences` are answered by it for a stored matchUp;
   * without it those two filters match only matchUps read in context.
   */
  structure?: StageSource;
};

// A requested 0 is a value (it matches nothing stored), not an absent filter
function isRequested(value: unknown) {
  return value != null && value !== '';
}

export function filterMatchUps(params: FilterMatchUpsArgs) {
  if (!Array.isArray(params.matchUps)) return [];
  const {
    matchUps,

    excludeMatchUpStatuses,
    hasParticipantsCount,
    isCollectionMatchUp,
    matchUpStatuses,
    hasWinningSide,
    matchUpFormats,
    roundPositions,
    matchUpFormat,
    collectionIds,
    isMatchUpTie,
    roundNumbers,
    matchUpIds,
    roundNames,

    filterMatchUpTypes = true,
    filterMatchUpIds = true,

    // only applies to inContext matchUps and only when processContext boolean is true
    stageSequences,
    scheduledDates,
    scheduledDate,
    participantIds,
    processContext,
    tournamentIds,
    matchUpTypes,
    structureIds,
    readyToScore,
    courtIds,
    eventIds,
    venueIds,
    structure,
    drawIds,
    stages,
  } = params;

  const targetParticipantIds = Array.isArray(participantIds) ? participantIds.filter(Boolean) : [];
  const targetMatchUpStatuses = Array.isArray(matchUpStatuses) ? matchUpStatuses.filter(Boolean) : [];
  const excludeTargetMatchUpStatuses = Array.isArray(excludeMatchUpStatuses)
    ? excludeMatchUpStatuses.filter(Boolean)
    : [];

  const targetStages = Array.isArray(stages) ? stages.filter(Boolean) : [];
  const targetStageSequences = Array.isArray(stageSequences) ? stageSequences.filter(isRequested) : [];
  const targetCollectionIds = Array.isArray(collectionIds) ? collectionIds.filter(Boolean) : [];
  const targetRoundNames = Array.isArray(roundNames) ? roundNames.filter(Boolean) : [];
  const targetRoundNumbers = Array.isArray(roundNumbers) ? roundNumbers.filter(isRequested) : [];
  const targetRoundPositions = Array.isArray(roundPositions) ? roundPositions.filter(isRequested) : [];

  // Large pure-membership ID lists → Sets for O(1) per-matchUp lookups.
  const targetMatchUpIds = new Set(Array.isArray(matchUpIds) && filterMatchUpIds ? matchUpIds.filter(Boolean) : []);
  const targetMatchUpTypes = Array.isArray(matchUpTypes) && filterMatchUpTypes ? matchUpTypes.filter(Boolean) : [];
  const targetCourtIds = Array.isArray(courtIds) ? courtIds.filter(Boolean) : [];
  const targetVenueIds = Array.isArray(venueIds) ? venueIds.filter(Boolean) : [];
  const targetMatchUpFormats =
    (Array.isArray(matchUpFormats) && matchUpFormats.filter(Boolean)) ||
    (typeof matchUpFormat === 'string' && [matchUpFormat]) ||
    [];
  const targetScheduledDates =
    (Array.isArray(scheduledDates) && scheduledDates.filter(Boolean).length && scheduledDates.filter(Boolean)) ||
    (typeof scheduledDate === 'string' && scheduledDate.length && [scheduledDate]) ||
    [];

  const targetTournamentIds = new Set(Array.isArray(tournamentIds) ? tournamentIds.filter(Boolean) : []);
  const targetEventIds = new Set(Array.isArray(eventIds) ? eventIds.filter(Boolean) : []);
  const targetDrawIds = new Set(Array.isArray(drawIds) ? drawIds.filter(Boolean) : []);
  const targetStructureIds = new Set(Array.isArray(structureIds) ? structureIds.filter(Boolean) : []);

  return matchUps.filter((matchUp) => {
    if (!passesBasicFilters({ matchUp, readyToScore, hasWinningSide, isMatchUpTie, isCollectionMatchUp })) {
      return false;
    }

    if (
      !passesMatchUpPropertyFilters({
        matchUp,
        structure,
        targetStages,
        targetStageSequences,
        targetCollectionIds,
        targetRoundNames,
        targetRoundNumbers,
        targetRoundPositions,
        targetMatchUpStatuses,
        excludeTargetMatchUpStatuses,
        targetMatchUpIds,
        targetMatchUpTypes,
        targetMatchUpFormats,
      })
    ) {
      return false;
    }

    if (!passesScheduleAndCourtFilters({ matchUp, targetScheduledDates, targetCourtIds, targetVenueIds })) {
      return false;
    }

    // participants are counted from sides, which a hydrated matchUp carries; a stored matchUp is counted once hydrated
    if (
      !processContext &&
      hasParticipantsCount &&
      Array.isArray(matchUp.sides) &&
      sideParticipantIds(matchUp).length < hasParticipantsCount
    ) {
      return false;
    }

    if (
      processContext &&
      !passesContextFilters({
        matchUp,
        targetTournamentIds,
        targetEventIds,
        targetDrawIds,
        targetStructureIds,
        targetParticipantIds,
        hasParticipantsCount,
      })
    ) {
      return false;
    }

    return true;
  });
}

function passesBasicFilters({
  matchUp,
  readyToScore,
  hasWinningSide,
  isMatchUpTie,
  isCollectionMatchUp,
}: Pick<MatchUpFilters, 'readyToScore' | 'hasWinningSide' | 'isMatchUpTie' | 'isCollectionMatchUp'> & {
  matchUp: FilterableMatchUp;
}) {
  if (readyToScore && !matchUp.readyToScore) return false;
  if (hasWinningSide === true && !([1, 2] as MatchUp['winningSide'][]).includes(matchUp.winningSide)) return false;
  if (hasWinningSide === false && matchUp.winningSide) return false;
  if (isMatchUpTie !== undefined) {
    if (isMatchUpTie && !matchUp.tieMatchUps) return false;
    if (!isMatchUpTie && matchUp.tieMatchUps) return false;
  }
  if (isCollectionMatchUp !== undefined) {
    if (isCollectionMatchUp && !matchUp.collectionId) return false;
    if (!isCollectionMatchUp && matchUp.collectionId) return false;
  }
  return true;
}

function passesMatchUpPropertyFilters({
  matchUp,
  structure,
  targetStages,
  targetStageSequences,
  targetCollectionIds,
  targetRoundNames,
  targetRoundNumbers,
  targetRoundPositions,
  targetMatchUpStatuses,
  excludeTargetMatchUpStatuses,
  targetMatchUpIds,
  targetMatchUpTypes,
  targetMatchUpFormats,
}: {
  matchUp: FilterableMatchUp;
  structure?: StageSource;
  targetStages: readonly (StageTypeUnion | undefined)[];
  targetStageSequences: readonly (string | number | undefined)[];
  targetCollectionIds: string[];
  targetRoundNames: string[];
  targetRoundNumbers: number[];
  targetRoundPositions: number[];
  targetMatchUpStatuses: NonNullable<MatchUpFilters['matchUpStatuses']>;
  excludeTargetMatchUpStatuses: string[];
  targetMatchUpIds: ReadonlySet<string>;
  targetMatchUpTypes: string[];
  targetMatchUpFormats: string[];
}) {
  // a matchUp read in context states its own; a stored one is answered by the structure it is read with
  const stage = matchUp.stage ?? structure?.stage;
  const stageSequence = matchUp.stageSequence ?? structure?.stageSequence;
  if (targetStages.length && !targetStages.includes(stage)) return false;
  // stored sequences are numbers while requested sequences may be strings: compare numerically
  if (
    targetStageSequences.length &&
    !targetStageSequences.some((sequence) => sequence != null && Number(sequence) === stageSequence)
  ) {
    return false;
  }
  if (targetCollectionIds.length && (!matchUp.collectionId || !targetCollectionIds.includes(matchUp.collectionId))) {
    return false;
  }
  if (targetRoundNames.length && (!matchUp.roundName || !targetRoundNames.includes(matchUp.roundName))) return false;
  if (targetRoundNumbers.length && (!matchUp.roundNumber || !targetRoundNumbers.includes(matchUp.roundNumber))) {
    return false;
  }
  if (
    targetRoundPositions.length &&
    (!matchUp.roundPosition || !targetRoundPositions.includes(matchUp.roundPosition))
  ) {
    return false;
  }
  if (
    targetMatchUpStatuses.length &&
    (!matchUp.matchUpStatus || !targetMatchUpStatuses.includes(matchUp.matchUpStatus))
  ) {
    return false;
  }
  if (
    excludeTargetMatchUpStatuses.length &&
    matchUp.matchUpStatus &&
    excludeTargetMatchUpStatuses.includes(matchUp.matchUpStatus)
  ) {
    return false;
  }
  if (targetMatchUpIds.size && !targetMatchUpIds.has(matchUp.matchUpId)) return false;
  if (
    targetMatchUpTypes.length &&
    (!matchUp.matchUpType || !includesMatchUpEventType(targetMatchUpTypes, matchUp.matchUpType))
  ) {
    return false;
  }
  if (
    targetMatchUpFormats.length &&
    (!matchUp.matchUpFormat || !targetMatchUpFormats.includes(matchUp.matchUpFormat))
  ) {
    return false;
  }
  return true;
}

function passesScheduleAndCourtFilters({
  matchUp,
  targetScheduledDates,
  targetCourtIds,
  targetVenueIds,
}: {
  matchUp: MatchUp;
  targetScheduledDates: string[];
  targetCourtIds: string[];
  targetVenueIds: string[];
}) {
  if (targetScheduledDates?.length) {
    const { scheduledTime } = scheduledMatchUpTime({ matchUp });
    const { scheduledDate: matchUpDate } = scheduledMatchUpDate({ matchUp });
    const scheduledTimeDate = extractDate(scheduledTime);
    const comparisonDate = scheduledTimeDate || matchUpDate;

    if (!targetScheduledDates.some((scheduledDate) => sameDay(scheduledDate, comparisonDate))) return false;
  }

  if (targetCourtIds.length) {
    const { courtId } = matchUpAssignedCourtId({ matchUp });
    // a match is on its assigned court; also listing that court in allocatedCourts does not take it off
    if (!targetCourtIds.filter(Boolean).includes(courtId as string)) return false;
  }

  if (targetVenueIds.length) {
    const { venueId } = matchUpAssignedVenueId({ matchUp });
    // A legacy time item can carry any value. Only equality with a requested venue id can match.
    if (!(targetVenueIds.filter(Boolean) as readonly unknown[]).includes(venueId)) return false;
  }

  return true;
}

function passesContextFilters({
  matchUp,
  targetTournamentIds,
  targetEventIds,
  targetDrawIds,
  targetStructureIds,
  targetParticipantIds,
  hasParticipantsCount,
}: {
  matchUp: FilterableMatchUp;
  targetTournamentIds: ReadonlySet<string | undefined>;
  targetEventIds: ReadonlySet<string | undefined>;
  targetDrawIds: ReadonlySet<string | undefined>;
  targetStructureIds: ReadonlySet<string | undefined>;
  targetParticipantIds: string[];
  hasParticipantsCount?: number;
}) {
  if (targetTournamentIds.size && !targetTournamentIds.has(matchUp.tournamentId)) return false;
  if (targetEventIds.size && !targetEventIds.has(matchUp.eventId)) return false;
  if (targetDrawIds.size && !targetDrawIds.has(matchUp.drawId)) return false;
  if (targetStructureIds.size && !targetStructureIds.has(matchUp.structureId)) return false;

  const matchUpParticipantIds = sideParticipantIds(matchUp);
  if (hasParticipantsCount && matchUpParticipantIds.length < hasParticipantsCount) return false;
  if (targetParticipantIds.length) {
    const containsTargetedParticipantId = targetParticipantIds.some((participantId) =>
      matchUpParticipantIds.includes(participantId),
    );
    if (!containsTargetedParticipantId) return false;
  }

  return true;
}

function sideParticipantIds(matchUp: Pick<MatchUp, 'sides'>): string[] {
  return (
    matchUp.sides
      ?.map(({ participantId }) => participantId)
      .filter((id): id is string => typeof id === 'string' && !!id) ?? []
  );
}
