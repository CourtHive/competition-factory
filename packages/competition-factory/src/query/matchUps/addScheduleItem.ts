import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { extractDate, extractTime } from '@Tools/dateTime';

// constants
import type { ParticipantMap } from '@Types/factoryTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import { BYE } from '@Constants/matchUpStatusConstants';

export function addScheduleItem(
  params: Pick<
    HydratedMatchUp,
    | 'matchUpId'
    | 'structureId'
    | 'drawId'
    | 'score'
    | 'matchUpStatus'
    | 'matchUpType'
    | 'roundNumber'
    | 'roundPosition'
    | 'schedule'
  > & { participantId: string; participantMap: ParticipantMap; potential?: boolean },
) {
  const {
    participantMap,
    participantId,
    matchUpStatus,
    roundPosition,
    structureId,
    matchUpType,
    roundNumber,
    matchUpId,
    potential,
    schedule,
    drawId,
    score,
  } = params;
  if (!schedule || !Object.keys(schedule).length) return;

  const ignoreMatchUp = matchUpStatus === BYE;
  if (!ignoreMatchUp) {
    participantMap[participantId].scheduleItems.push({
      ...schedule,
      scheduledDate: extractDate(schedule?.scheduledDate),
      scheduledTime: extractTime(schedule?.scheduledTime),
      checkScoreHasValue: checkScoreHasValue({ score }),
      matchUpStatus,
      roundPosition,
      structureId,
      matchUpType,
      roundNumber,
      matchUpId,
      potential,
      drawId,
    });
  }
}
