import { allTournamentMatchUps } from '@Query/matchUps/getAllTournamentMatchUps';
import { modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { matchUpScheduleLocked } from '@Query/matchUp/isScheduleLocked';
import { allDrawMatchUps } from '@Query/matchUps/getAllDrawMatchUps';

import type { MatchUpSchedule } from '@Types/tournamentTypes';

// constants
import { MATCHUP_NOT_FOUND, SCHEDULE_LOCKED } from '@Constants/errorConditionConstants';
import { DrawDefinition, Event, Tournament } from '@Types/tournamentTypes';
import { SUCCESS } from '@Constants/resultConstants';
import {
  ALLOCATE_COURTS,
  ASSIGN_COURT,
  ASSIGN_OFFICIAL,
  ASSIGN_SCOREKEEPER,
  ASSIGN_TIMEKEEPER,
  ASSIGN_VENUE,
  COURT_ANNOTATION,
  COURT_ORDER,
  END_TIME,
  HOME_PARTICIPANT_ID,
  RESUME_TIME,
  SCHEDULED_DATE,
  SCHEDULED_TIME,
  START_TIME,
  STOP_TIME,
  TIME_MODIFIERS,
} from '@Constants/timeItemConstants';

// Clearing any of these removes the matchUp's PLACEMENT — the court it was on,
// or the day and time it was on it. `calledAt` is a claim about that placement
// ("called to court"), has no legacy itemType to key off, and so cannot be
// reached by the map below. It goes with them: `clearScheduledMatchUps` already
// drops the stamp on a bulk unschedule, and a single-matchUp unschedule that
// left it behind produced matchUps asserting a call to a court they are not on.
const PLACEMENT_ITEM_TYPES = new Set([ASSIGN_COURT, SCHEDULED_DATE, SCHEDULED_TIME]);
// `timeOrder` (first-class only, no legacy itemType) orders a matchUp within its date and time: clearing either clears it
const TIME_BLOCK_ITEM_TYPES = new Set([SCHEDULED_DATE, SCHEDULED_TIME]);

// Map of legacy itemType → first-class MatchUpSchedule attribute for the
// CODES promotion. clearMatchUpSchedule must wipe BOTH surfaces so that
// records written in any schemaWriteMode are cleanly reset.
const ITEM_TYPE_TO_SCHEDULE_ATTR: Record<string, keyof MatchUpSchedule> = {
  [ALLOCATE_COURTS]: 'allocatedCourts',
  [ASSIGN_COURT]: 'courtId',
  [ASSIGN_OFFICIAL]: 'official',
  [ASSIGN_SCOREKEEPER]: 'scorekeeper',
  [ASSIGN_TIMEKEEPER]: 'timekeeper',
  [ASSIGN_VENUE]: 'venueId',
  [COURT_ANNOTATION]: 'courtAnnotation',
  [COURT_ORDER]: 'courtOrder',
  [HOME_PARTICIPANT_ID]: 'homeParticipantId',
  [SCHEDULED_DATE]: 'scheduledDate',
  [SCHEDULED_TIME]: 'scheduledTime',
  [TIME_MODIFIERS]: 'timeModifiers',
};

export function clearMatchUpSchedule({
  scheduleAttributes = [
    ALLOCATE_COURTS,
    ASSIGN_COURT,
    ASSIGN_VENUE,
    SCHEDULED_DATE,
    SCHEDULED_TIME,
    START_TIME,
    END_TIME,
    RESUME_TIME,
    STOP_TIME,
  ],
  overrideScheduleLock,
  tournamentRecord,
  drawDefinition,
  matchUpId,
  event,
}: {
  overrideScheduleLock?: boolean;
  scheduleAttributes?: string[];
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  matchUpId: string;
  event?: Event;
}) {
  const stack = 'clearMatchUpSchedule';
  const matchUp = drawDefinition
    ? allDrawMatchUps({
        matchUpFilters: { matchUpIds: [matchUpId] },
        inContext: false,
        drawDefinition,
      }).matchUps?.[0]
    : allTournamentMatchUps({
        matchUpFilters: { matchUpIds: [matchUpId] },
        tournamentRecord,
        inContext: false,
      }).matchUps?.[0];

  if (!matchUp) return { error: MATCHUP_NOT_FOUND };

  // A pinned placement is not cleared by a single-matchUp clear either. Callers
  // that have confirmed the intent with the operator pass `overrideScheduleLock`
  // (the lock itself survives — only setMatchUpScheduleLock removes it).
  if (!overrideScheduleLock && matchUpScheduleLocked({ matchUp })) return { error: SCHEDULE_LOCKED };

  const newTimeItems = (matchUp.timeItems ?? []).filter(
    (timeItem) => timeItem?.itemType && !scheduleAttributes.includes(timeItem?.itemType),
  );
  matchUp.timeItems = newTimeItems;

  // CODES: also strip any first-class `matchUp.schedule.*` attributes
  // whose itemType is being cleared.
  if (matchUp.schedule) {
    for (const itemType of scheduleAttributes) {
      const attr = ITEM_TYPE_TO_SCHEDULE_ATTR[itemType];
      if (attr) delete matchUp.schedule[attr];
    }
    if (scheduleAttributes.some((itemType) => PLACEMENT_ITEM_TYPES.has(itemType))) delete matchUp.schedule.calledAt;
    // the order within a time block goes with the date or the time that made the block
    if (scheduleAttributes.some((itemType) => TIME_BLOCK_ITEM_TYPES.has(itemType))) delete matchUp.schedule.timeOrder;
    if (Object.keys(matchUp.schedule).length === 0) delete matchUp.schedule;
  }

  modifyMatchUpNotice({
    tournamentId: tournamentRecord?.tournamentId,
    context: stack,
    drawDefinition,
    matchUp,
    event,
  });

  return { ...SUCCESS };
}
