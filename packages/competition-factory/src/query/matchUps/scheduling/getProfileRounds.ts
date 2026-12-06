import { validateSchedulingProfile } from '@Query/scheduling/validateSchedulingProfile';
import { getSchedulingProfile } from '@Query/scheduling/getSchedulingProfile';
import { getRoundId } from '@Query/matchUps/scheduling/schedulingUtils';
import { definedAttributes } from '@Tools/definedAttributes';

// constants and types
import { ErrorType, INVALID_TOURNAMENT_RECORD, NOT_FOUND } from '@Constants/errorConditionConstants';
import { ScheduleProfileDate, ScheduleProfileRound, Tournament } from '@Types/tournamentTypes';

/** a profiled round as `getProfileRounds` lists it: the round it names and the date it is profiled on */
export type ProfileRoundReference = Pick<
  ScheduleProfileRound,
  'tournamentId' | 'eventId' | 'drawId' | 'structureId' | 'roundNumber' | 'roundSegment'
> & {
  scheduleDate: string;
  /** tournamentId|eventId|drawId|structureId|roundNumber (a round robin's container structure) */
  id: string;
};

type GetProfileRoundsArgs = {
  tournamentRecords?: { [key: string]: Tournament };
  tournamentRecord?: Tournament;
  /** validated when given; otherwise the stored profile */
  schedulingProfile?: ScheduleProfileDate[];
  withRoundId?: boolean;
};
export function getProfileRounds({
  tournamentRecords,
  schedulingProfile,
  tournamentRecord,
  withRoundId,
}: GetProfileRoundsArgs): {
  /** by round id, the segment count of a segmented round */
  segmentedRounds?: { [roundId: string]: number };
  profileRounds?: ProfileRoundReference[];
  error?: ErrorType;
} {
  if (tournamentRecord && !tournamentRecords) {
    if (typeof tournamentRecord !== 'object') {
      return { error: INVALID_TOURNAMENT_RECORD };
    } else {
      tournamentRecords = { [tournamentRecord.tournamentId]: tournamentRecord };
    }
  }

  if (schedulingProfile) {
    const profileValidity = validateSchedulingProfile({
      tournamentRecords,
      schedulingProfile,
    });

    if (profileValidity.error) return profileValidity;
  }

  if (!schedulingProfile && tournamentRecords) {
    const result = getSchedulingProfile({ tournamentRecords });
    if (result.error) return result;
    schedulingProfile = result.schedulingProfile;
  }

  if (!schedulingProfile) return { error: NOT_FOUND };

  const segmentedRounds: { [key: string]: number } = {};

  const profileRounds = schedulingProfile
    // a validated profile (and a stored one, validated when set) has venues, and rounds on each
    // TODO(B10): A record imported with a profile date without venues throws when listing its rounds.
    .map(({ venues, scheduleDate }) =>
      venues!.map(({ rounds }) =>
        rounds!.map((round) => {
          const roundRef = getRoundId(round);
          if (roundRef.roundSegment?.segmentsCount) {
            segmentedRounds[roundRef.id] = roundRef.roundSegment.segmentsCount;
          }
          return definedAttributes({
            // TODO(B10): roundRef overwrites this choice, so withRoundId false still returns the ID.
            id: withRoundId ? roundRef.id : undefined,
            scheduleDate,
            ...roundRef,
          });
        }),
      ),
    )
    .flat(Infinity) as ProfileRoundReference[];

  return { profileRounds, segmentedRounds };
}
