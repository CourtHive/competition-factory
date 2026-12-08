import { getContainedStructures } from '@Query/drawDefinition/getContainedStructures';
import { allTournamentMatchUps } from '@Query/matchUps/getAllTournamentMatchUps';
import { addSchedulingProfileRoundRecorded } from './recordedWrites';
import { intersection, unique } from '@Tools/arrays';

// constants and types
import { ErrorType, INVALID_VALUES } from '@Constants/errorConditionConstants';
import { Tournament } from '@Types/tournamentTypes';

type GenerateSchedulingProfileArgs = {
  tournamentRecord: Tournament;
  schedulingProfile: any;
};
/** a round the mock scheduling profile placed: the round as `addSchedulingProfileRound` took it, with its names */
type ScheduledRound = {
  tournamentId: string;
  structureId: string;
  roundNumber?: number;
  roundSegment?: unknown;
  eventId: string;
  drawId: string;
  structureName?: string;
  roundName?: string;
  drawName?: string;
};

/** the part of a scheduling profile whose finishing ranges are checked before any round is added */
type ProfileRanges = { venues?: { rounds?: { winnerFinishingPositionRange?: unknown }[] }[] }[];

export function generateScheduledRounds({ schedulingProfile, tournamentRecord }: GenerateSchedulingProfileArgs): {
  scheduledRounds?: ScheduledRound[];
  error?: ErrorType;
} {
  // an object that is not an array passed this check and threw in the loop below (M15, 2026-10-17)
  if (!Array.isArray(schedulingProfile)) return { error: INVALID_VALUES };

  // a malformed range is refused before any round is added, rather than read as no filter at all
  const malformedRange = (schedulingProfile as ProfileRanges).some((dateProfile) =>
    (dateProfile?.venues ?? []).some((venue) =>
      (venue?.rounds ?? []).some((round) => {
        const range = round?.winnerFinishingPositionRange;
        return range != null && !parseFinishingRange(range);
      }),
    ),
  );
  if (malformedRange) return { error: INVALID_VALUES };

  const containedStructures: Record<string, string[]> = getContainedStructures({
    tournamentRecord,
  }).containedStructures;
  const matchUps = allTournamentMatchUps({ tournamentRecord }).matchUps ?? [];

  const { tournamentId } = tournamentRecord;
  const scheduledRounds: any[] = [];

  for (const dateProfile of schedulingProfile) {
    const { scheduleDate, venues = [] } = dateProfile;

    for (const venue of venues) {
      const { rounds, venueId } = venue;

      for (const round of rounds) {
        const { drawId, winnerFinishingPositionRange, roundSegment } = round;

        const targetMatchUps = matchUps.filter((matchUp) => {
          const targetRange = winnerFinishingPositionRange != null && parseFinishingRange(winnerFinishingPositionRange);
          const range = matchUp.finishingPositionRange?.winner;

          return (
            matchUp.drawId === drawId &&
            (!round.roundNumber || matchUp.roundNumber === round.roundNumber) &&
            // a finishing-range filter selects only matchUps that have a range matching it: a matchUp without one
            // (an ad hoc round) is selected only when no range is requested
            (!targetRange ||
              (!!range &&
                (intersection(range, targetRange).length === 2 ||
                  (unique(range).length === unique(targetRange).length &&
                    intersection(range, targetRange).length === unique(range).length))))
          );
        });

        const targetMatchUp = targetMatchUps[0];

        if (targetMatchUp) {
          const { eventId, roundNumber, drawName, structureName, roundName } = targetMatchUp;
          let structureId = targetMatchUp.structureId;

          if (roundNumber && !winnerFinishingPositionRange) {
            structureId =
              Object.keys(containedStructures).find((containingStructureId) =>
                containedStructures[containingStructureId].includes(structureId),
              ) ?? structureId;
          }

          const roundToSchedule = {
            tournamentId,
            structureId,
            roundNumber,
            roundSegment,
            eventId,
            drawId,
          };

          const result = addSchedulingProfileRoundRecorded({
            tournamentRecords: { [tournamentId]: tournamentRecord },
            round: roundToSchedule,
            scheduleDate,
            venueId,
          });
          if (result.error) return result;

          scheduledRounds.push({
            structureName,
            roundName,
            drawName,
            ...roundToSchedule,
          });
        }
      }
    }
  }

  return { scheduledRounds };
}

/** a winner finishing position range is written 'low-high', both whole numbers: e.g. '1-2' or '9-16' */
function parseFinishingRange(range: unknown): number[] | undefined {
  if (typeof range !== 'string') return undefined;
  const match = /^(\d+)-(\d+)$/.exec(range.trim());
  return match ? [+match[1], +match[2]] : undefined;
}
