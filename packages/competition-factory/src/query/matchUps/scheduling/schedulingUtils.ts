import { findMatchUpFormatTiming } from '@Acquire/findMatchUpFormatTiming';
import { timingCategoryName } from '@Query/event/timingCategoryName';
import { definedAttributes } from '@Tools/definedAttributes';
import { instanceCount } from '@Tools/arrays';

// constants and types
import { BYE, completedMatchUpStatuses } from '@Constants/matchUpStatusConstants';
import type { TournamentRecords } from '@Types/factoryTypes';
import type { Event } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';

export function getRoundId(obj: ProfileRound) {
  const { containerStructureId, roundSegment, isRoundRobin, tournamentId, roundNumber, structureId, eventId, drawId } =
    obj;
  const relevantStructureId = isRoundRobin ? containerStructureId : structureId;

  // retain order
  const id = [
    tournamentId, // 1
    eventId, // 2
    drawId, // 3
    relevantStructureId, // 4
    roundNumber, // 5
  ].join('|');

  return definedAttributes({
    structureId: relevantStructureId,
    roundSegment,
    tournamentId,
    roundNumber,
    eventId,
    drawId,
    id,
  });
}

export type ProfileRound = {
  roundSegment?: { segmentNumber: number; segmentsCount: number };
  containerStructureId?: string;
  isRoundRobin?: boolean;
  tournamentId?: string;
  structureId?: string;
  roundNumber?: number;
  eventId?: string;
  drawId?: string;
};
export type ProfileVenue = { venueId: string; rounds: ProfileRound[] };
export type DateSchedulingProfile = { scheduleDate: string; venues: ProfileVenue[] };

// identifies a profiled round, or one segment of it, independently of the venue it is profiled at
export function getProfileRoundKey(round?: ProfileRound): string {
  const { segmentNumber, segmentsCount } = round?.roundSegment ?? {};
  const segment = segmentsCount ? `${segmentNumber}/${segmentsCount}` : '';
  return [getRoundId(round ?? {}).id, segment].join('|');
}

export function getRoundTiming({
  round,
  matchUps,
  events,
  tournamentRecords,
}: {
  round: Pick<HydratedMatchUp, 'eventId' | 'drawId' | 'tournamentId'>;
  matchUps: HydratedMatchUp[];
  events: (Event & { categoryType?: string })[];
  tournamentRecords?: TournamentRecords;
}) {
  // timing is read from the records' policies: in-context matchUps alone carry no timing to report
  if (!tournamentRecords) return undefined;

  const event = events.find((event) => event.eventId === round.eventId);
  const { eventType, categoryType } = event ?? {};
  const formatCounts = instanceCount(matchUps.map(({ matchUpFormat }) => matchUpFormat));
  // a line is timed by its own type, never by its TEAM event's
  const typeOf = (matchUpFormat: string) =>
    matchUps.find((matchUp) => matchUp.matchUpFormat === matchUpFormat)?.matchUpType ?? eventType;

  let roundMinutes = 0;
  Object.keys(formatCounts).forEach((matchUpFormat) => {
    const formatCount = formatCounts[matchUpFormat];
    const result = findMatchUpFormatTiming({
      categoryName: timingCategoryName(event),
      tournamentId: round.tournamentId,
      eventId: round.eventId,
      drawId: round.drawId,
      eventType: typeOf(matchUpFormat),
      tournamentRecords,
      matchUpFormat,
      categoryType,
    } as Parameters<typeof findMatchUpFormatTiming>[0]);
    if (result.error) return result;
    // no timing policy and no default leaves averageMinutes undefined, and the round's minutes NaN
    const formatMinutes = result.averageMinutes! * formatCount;
    if (!isNaN(roundMinutes)) roundMinutes += formatMinutes;
    return undefined;
  });

  return { roundMinutes };
}

export function getFinishingPositionDetails(matchUps: HydratedMatchUp[] | undefined) {
  return (matchUps ?? []).reduce(
    (best, matchUp) => {
      const sum = (matchUp.finishingPositionRange?.winner ?? []).reduce((a, b) => a + b, 0);
      const winnerFinishingPositionRange = (matchUp.finishingPositionRange?.winner ?? []).join('-') || '';
      return !best.minFinishingSum || sum < best.minFinishingSum
        ? { minFinishingSum: sum, winnerFinishingPositionRange }
        : best;
    },
    { minFinishingSum: 0, winnerFinishingPositionRange: '' },
  );
}

export function getRoundProfile(matchUps: HydratedMatchUp[]) {
  const matchUpsCount = matchUps.length;
  const byeCount = matchUps.filter(({ sides }) => sides?.some(({ bye }) => bye)).length || 0;
  const completedCount =
    matchUps.filter(
      ({ winningSide, matchUpStatus }) =>
        winningSide || (completedMatchUpStatuses as readonly (typeof matchUpStatus)[]).includes(matchUpStatus),
    ).length || 0;
  const scheduledCount =
    matchUps.filter(
      ({ schedule, matchUpStatus }) => schedule?.scheduledDate && schedule?.scheduledTime && matchUpStatus !== BYE,
    ).length || 0;
  const consideredCount = matchUpsCount - byeCount;
  const isComplete = consideredCount === completedCount;
  const unscheduledCount = consideredCount - scheduledCount;
  // incomplete is not yet played: scheduling a matchUp does not complete it
  const incompleteCount = consideredCount - completedCount;
  const isScheduled = consideredCount === scheduledCount;
  return {
    unscheduledCount,
    incompleteCount,
    scheduledCount,
    completedCount,
    matchUpsCount,
    isScheduled,
    isComplete,
    byeCount,
  };
}
