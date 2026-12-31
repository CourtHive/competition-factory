import {
  DRAW_ID,
  enter,
  expectRefused,
  matchUpAt,
  matchUps,
  newDraw,
  played,
  record,
  standing,
  storedAt,
} from './callExamples';
import { afterEach, describe, expect, it } from 'vitest';
import tournamentEngine from '@Engines/syncEngine';
import { matchUpGovernor } from '../../../../index';

// constants
import { INVALID_PARTICIPANT_ID, MISSING_TOURNAMENT_RECORD, VENUE_NOT_FOUND } from '@Constants/errorConditionConstants';
import { FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { DEFAULTED, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_SCHEDULING } from '@Constants/policyConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';

/**
 * A result may be sent together with a schedule, and a matchUp may or may not have a schedule when its result
 * arrives. The result means the same either way, and a schedule that cannot be stored refuses the whole call.
 */

afterEach(() => tournamentEngine.reset());

const DATE = '2027-03-02';
const first = { roundNumber: 1, roundPosition: 1 };
const second = { roundNumber: 1, roundPosition: 2 };
const third = { roundNumber: 1, roundPosition: 3 };
const semifinal = { roundNumber: 2, roundPosition: 1 };
const consolation = { drawType: FIRST_MATCH_LOSER_CONSOLATION };

describe('a result means the same with and without a schedule', () => {
  /** a played result, a carried walkover, a double walkover and a correction, entered in a draw with a consolation */
  function results() {
    enter(first, played(1));
    enter(second, { matchUpStatus: WALKOVER, winningSide: 2 }, { propagateExitStatus: true });
    enter(third, { matchUpStatus: DOUBLE_WALKOVER });
    enter(first, played(2));
    enter(semifinal, played(1));
  }

  it('gives the same draw whether every matchUp, or none, was scheduled before the results arrived', () => {
    newDraw(consolation, { startDate: DATE, endDate: DATE });
    results();
    const unscheduled = standing();

    newDraw(consolation, { startDate: DATE, endDate: DATE });
    for (const [index, matchUp] of matchUps().entries()) {
      const schedule = { scheduledDate: DATE };
      const scheduled = tournamentEngine.addMatchUpScheduleItems({
        drawId: DRAW_ID,
        matchUpId: matchUp.matchUpId,
        schedule,
      });
      expect(scheduled.success, `${index}: ${JSON.stringify(scheduled.error)}`).toBe(true);
    }
    results();
    expect(matchUps().every((matchUp) => matchUp.schedule?.scheduledDate === DATE)).toBe(true);
    expect(standing()).toStrictEqual(unscheduled);
  });

  it('gives the same draw whether a result is sent alone or together with a start time', () => {
    newDraw(consolation, { startDate: DATE, endDate: DATE });
    enter(first, played(1));
    const alone = standing();

    newDraw(consolation, { startDate: DATE, endDate: DATE });
    enter(first, played(1), { schedule: { startTime: `${DATE}T10:00` } });
    expect(matchUpAt(first).schedule.startTime).toBeDefined();
    expect(standing()).toStrictEqual(alone);
  });
});

describe('a schedule that cannot be stored refuses the whole call', () => {
  it.each([
    ['a home participant who is not in the tournament', { homeParticipantId: 'nobody' }, INVALID_PARTICIPANT_ID],
    ['a venue that does not exist', { venueId: 'nowhere' }, VENUE_NOT_FOUND],
  ])('stores no part of a schedule that names %s beside a valid date', (_, invalid, error) => {
    newDraw({}, { startDate: DATE, endDate: DATE });
    const { matchUpId } = matchUpAt(first);
    const schedule = { scheduledDate: DATE, ...invalid };
    expectRefused(() => tournamentEngine.addMatchUpScheduleItems({ drawId: DRAW_ID, matchUpId, schedule }), error);
    expect(matchUpAt(first).schedule?.scheduledDate).toBeUndefined();
  });

  it('stores neither the result nor the valid date when a result is sent with such a schedule', () => {
    newDraw({}, { startDate: DATE, endDate: DATE });
    const { matchUpId } = matchUpAt(first);
    const schedule = { scheduledDate: DATE, homeParticipantId: 'nobody' };
    expectRefused(
      () => tournamentEngine.setMatchUpStatus({ drawId: DRAW_ID, matchUpId, outcome: played(1), schedule }),
      INVALID_PARTICIPANT_ID,
    );
    expect(matchUpAt(first).matchUpStatus).toEqual(TO_BE_PLAYED);
    expect(matchUpAt(first).schedule?.scheduledDate).toBeUndefined();
  });
});

describe('a result sent with a schedule needs the tournament it is scheduled in', () => {
  /** the draw and its event as plain data, handed to the call without a tournament record */
  function drawAndEvent() {
    const event = record().events[0];
    return { event, drawDefinition: event.drawDefinitions[0] };
  }

  it('refuses a played result sent with a start time when no tournament is given, and accepts it without the time', () => {
    newDraw();
    const { matchUpId } = matchUpAt(first);
    const { drawDefinition, event } = drawAndEvent();
    const before = structuredClone(drawDefinition);
    const call = { drawDefinition, event, matchUpId, outcome: played(1) };
    const refused: any = matchUpGovernor.setMatchUpStatus({ ...call, schedule: { startTime: '10:00' } });
    expect(refused.error).toEqual(MISSING_TOURNAMENT_RECORD);
    expect(drawDefinition).toStrictEqual(before);
    expect((matchUpGovernor.setMatchUpStatus(call) as any).success).toBe(true);
  });

  it.each([
    ['carrying the exit on', { propagateExitStatus: true }],
    ['not carrying the exit on', { propagateExitStatus: false }],
    ['saying nothing about carrying the exit on', {}],
  ])('refuses a carried walkover renamed a default with a start time, %s', (_, flags) => {
    newDraw(consolation);
    enter(first, { matchUpStatus: WALKOVER, winningSide: 1 }, { propagateExitStatus: true });
    const { matchUpId } = matchUpAt(first);
    const { drawDefinition, event } = drawAndEvent();
    const before = structuredClone(drawDefinition);
    const refused: any = matchUpGovernor.setMatchUpStatus({
      outcome: { matchUpStatus: DEFAULTED, winningSide: 1 },
      schedule: { startTime: '10:00' },
      drawDefinition,
      matchUpId,
      event,
      ...flags,
    });
    expect(refused.error).toEqual(MISSING_TOURNAMENT_RECORD);
    expect(drawDefinition).toStrictEqual(before);
    expect(storedAt(first).matchUpStatus).toEqual(WALKOVER);
  });
});

describe('a team matchUp takes no court time of its own', () => {
  it('times each line by its own type, never by a figure for team matchUps', () => {
    const minutes = { [SINGLES]: 30, [DOUBLES]: 45, [TEAM]: 60, default: 90 };
    const policyDefinitions = {
      [POLICY_TYPE_SCHEDULING]: {
        defaultTimes: { averageTimes: [{ minutes }], recoveryTimes: [{ minutes: { default: 0 } }] },
      },
    };
    const tieFormat = {
      collectionDefinitions: [
        {
          collectionId: 'singles',
          matchUpType: SINGLES,
          matchUpCount: 2,
          matchUpValue: 1,
          matchUpFormat: 'SET1-S:6/TB7',
        },
        {
          collectionId: 'doubles',
          matchUpType: DOUBLES,
          matchUpCount: 1,
          matchUpValue: 1,
          matchUpFormat: 'SET1-S:6/TB7',
        },
      ],
      winCriteria: { valueGoal: 2 },
    };
    newDraw({ eventType: TEAM, drawSize: 4, tieFormat }, { policyDefinitions, startDate: DATE, endDate: DATE });
    const team = matchUpAt(first);
    for (const line of team.tieMatchUps) {
      const scheduled = tournamentEngine.addMatchUpScheduleItems({
        schedule: { scheduledDate: DATE, scheduledTime: '09:00' },
        matchUpId: line.matchUpId,
        drawId: DRAW_ID,
      });
      expect(scheduled.success).toBe(true);
    }
    const lines = tournamentEngine
      .allTournamentMatchUps({
        inContext: true,
        afterRecoveryTimes: true,
        matchUpFilters: { matchUpTypes: [SINGLES, DOUBLES] },
      })
      .matchUps.filter((line: any) => line.matchUpTieId === team.matchUpId);
    expect(lines).toHaveLength(3);
    for (const line of lines) expect(line.schedule.averageMinutes).toEqual(minutes[line.matchUpType as 'SINGLES']);
  });
});
