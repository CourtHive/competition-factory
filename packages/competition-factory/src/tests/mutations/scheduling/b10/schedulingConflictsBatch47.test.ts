import { checkRequestConflicts } from '@Mutate/matchUps/schedule/scheduleMatchUps/checkRequestConflicts';
import { auditAutoScheduling } from '@Mutate/matchUps/schedule/schedulers/auditAutoScheduling';
import garman from '@Assemblies/generators/scheduling/garman/garman';
import competitionEngine from '@Engines/syncEngine';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { INVALID_VALUES, MISSING_VALUE } from '@Constants/errorConditionConstants';
import { SCHEDULE_ISSUE_IDS, SCHEDULE_STATE } from '@Constants/scheduleConstants';
import { ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { AUTO_SCHEDULING_AUDIT } from '@Constants/auditConstants';
import { PERSON_REQUESTS } from '@Constants/extensionConstants';
import { DO_NOT_SCHEDULE } from '@Constants/requestConstants';
import { SINGLES, TEAM } from '@Constants/eventConstants';

const DATE = '2026-03-02';
const VENUE = 'venue-1';

/** a single matchUp (drawSize 2) on one court, its round profiled on DATE from 10:00 */
function singleMatchUpFixture(eventType = SINGLES) {
  mocksEngine.generateTournamentRecord({
    venueProfiles: [{ venueId: VENUE, courtsCount: 1, startTime: '10:00', endTime: '20:00' }],
    drawProfiles: [{ drawSize: 2, eventType }],
    startDate: DATE,
    endDate: DATE,
    setState: true,
  });
  const { rounds } = tournamentEngine.getRounds();
  const result: any = tournamentEngine.setSchedulingProfile({
    schedulingProfile: [{ scheduleDate: DATE, venues: [{ venueId: VENUE, rounds }] }],
  });
  expect(result.success).toEqual(true);
  const [matchUp] = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { matchUpTypes: [eventType] } }).matchUps;
  return { matchUp };
}

const allDay = { date: DATE, startTime: '08:00', endTime: '20:00', requestType: DO_NOT_SCHEDULE };

describe('request conflicts', () => {
  it('a team member unavailable for the day blocks the team matchUp', () => {
    const { matchUp } = singleMatchUpFixture(TEAM);
    const member = matchUp.sides[0].participant.individualParticipants[0];
    let result: any = tournamentEngine.addPersonRequests({ personId: member.person.personId, requests: [allDay] });
    expect(result.success).toEqual(true);

    result = tournamentEngine.scheduleMatchUps({ scheduleDate: DATE, matchUpIds: [matchUp.matchUpId] });
    expect(result.success).toEqual(true);
    expect(result.scheduledMatchUpIds).toEqual([]);
    expect(result.requestConflicts.length).toEqual(1);
    expect(result.requestConflicts[0].request.personId).toEqual(member.person.personId);
    expect(result.requestConflicts[0].matchUpIds).toEqual([matchUp.matchUpId]);
  });

  it('a person on a side and among the potentials is one conflict, not two', () => {
    const person = { personId: 'p1' };
    const matchUp = {
      matchUpId: 'm1',
      sides: [{ participant: { participantId: 'a', person } }],
      potentialParticipants: [[{ participantId: 'a', person }]],
    };
    const personRequests = { p1: [{ ...allDay, requestId: 'r1' }] };
    const { conflicts } = checkRequestConflicts({
      scheduleTime: '10:00',
      scheduleDate: DATE,
      personRequests,
      matchUp,
    });
    expect(conflicts.length).toEqual(1);
  });

  it('a check without a request map finds no conflicts', () => {
    const matchUp = { matchUpId: 'm1', sides: [{ participant: { participantId: 'a', person: { personId: 'p1' } } }] };
    const { conflicts } = checkRequestConflicts({
      personRequests: undefined,
      scheduleTime: '10:00',
      scheduleDate: DATE,
      matchUp,
    });
    expect(conflicts).toEqual([]);
  });

  it('two people with id-less stored requests are each recorded as a conflict', () => {
    const { matchUp } = singleMatchUpFixture();
    const personIds = matchUp.sides.map(({ participant }) => participant.person.personId);
    for (const personId of personIds) {
      const result: any = tournamentEngine.addPersonRequests({ personId, requests: [allDay] });
      expect(result.success).toEqual(true);
    }
    // requests stored before requests carried ids
    const { tournamentRecord } = tournamentEngine.getTournament();
    const extension = tournamentRecord.extensions.find(({ name }) => name === PERSON_REQUESTS);
    for (const { requests } of extension.value) for (const request of requests) delete request.requestId;
    tournamentEngine.setState(tournamentRecord);

    const result: any = tournamentEngine.scheduleProfileRounds({ scheduleDates: [DATE] });
    expect(result.success).toEqual(true);
    const recorded = result.requestConflicts[DATE].map(({ request }) => request.personId);
    expect(recorded.toSorted((a, b) => a.localeCompare(b))).toEqual(personIds.toSorted((a, b) => a.localeCompare(b)));
  });
});

describe('person requests are refused before they are stored', () => {
  function personFixture() {
    mocksEngine.generateTournamentRecord({ startDate: DATE, endDate: DATE, setState: true });
    const { participants } = tournamentEngine.getParticipants();
    return participants[0].person.personId;
  }

  it('an unavailable period ending before its start is refused', () => {
    const personId = personFixture();
    const result: any = tournamentEngine.addPersonRequests({
      requests: [{ ...allDay, startTime: '12:00', endTime: '10:00' }],
      personId,
    });
    expect(result.error).toEqual(INVALID_VALUES);
    expect(tournamentEngine.getPersonRequests().personRequests[personId]).toBeUndefined();
  });

  it('an unavailable period without its end is refused', () => {
    const personId = personFixture();
    const result: any = tournamentEngine.addPersonRequests({
      requests: [{ date: DATE, startTime: '12:00', requestType: DO_NOT_SCHEDULE }],
      personId,
    });
    expect(result.error).toEqual(INVALID_VALUES);
    expect(tournamentEngine.getPersonRequests().personRequests[personId]).toBeUndefined();
  });

  it('a modification that adds a request without a person is refused and changes nothing', () => {
    const personId = personFixture();
    let result: any = tournamentEngine.addPersonRequests({ personId, requests: [allDay] });
    expect(result.success).toEqual(true);
    const [stored] = tournamentEngine.getPersonRequests().personRequests[personId];

    result = tournamentEngine.modifyPersonRequests({
      requests: [{ ...stored, startTime: '09:00' }, allDay],
    });
    expect(result.error).toEqual(MISSING_VALUE);
    const { personRequests } = tournamentEngine.getPersonRequests();
    expect(Object.keys(personRequests)).toEqual([personId]);
    expect(personRequests[personId].map(({ startTime }) => startTime)).toEqual(['08:00']);
  });
});

describe('scheduling profile validation', () => {
  function roundRobinFixture() {
    const {
      drawIds: [drawId],
      venueIds: [venueId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 6, drawType: ROUND_ROBIN, structureOptions: { groupSize: 3 } }],
      venueProfiles: [{ courtsCount: 2 }],
      startDate: DATE,
      endDate: DATE,
      setState: true,
    });
    const { tournamentRecord } = tournamentEngine.getTournament();
    const [event] = tournamentRecord.events;
    const [drawDefinition] = event.drawDefinitions;
    const [, secondGroup] = drawDefinition.structures[0].structures;
    const round = (structureId: string, roundNumber: number, roundSegment?: any) => ({
      tournamentId: tournamentRecord.tournamentId,
      eventId: event.eventId,
      roundSegment,
      structureId,
      roundNumber,
      drawId,
    });
    const profile = (rounds: any[]) => [{ scheduleDate: DATE, venues: [{ venueId, rounds }] }];
    return { tournamentRecord, secondGroup, round, profile, containerId: drawDefinition.structures[0].structureId };
  }

  it('a group is scheduled only for the rounds it plays', () => {
    const { tournamentRecord, secondGroup, round, profile } = roundRobinFixture();
    // the second group plays round 1 only; the first still plays rounds 1 to 3
    const groupId = secondGroup.structureId;
    const group = tournamentRecord.events[0].drawDefinitions[0].structures[0].structures[1];
    group.matchUps = group.matchUps.filter(({ roundNumber }) => roundNumber === 1);
    tournamentEngine.setState(tournamentRecord);

    let result: any = tournamentEngine.setSchedulingProfile({ schedulingProfile: profile([round(groupId, 1)]) });
    expect(result.success).toEqual(true);
    result = tournamentEngine.setSchedulingProfile({ schedulingProfile: profile([round(groupId, 2)]) });
    expect(result.error).toEqual(INVALID_VALUES);
  });

  it('segment numbers below 1 are refused', () => {
    const { round, profile, containerId } = roundRobinFixture();
    let result: any = tournamentEngine.setSchedulingProfile({
      schedulingProfile: profile([round(containerId, 1, { segmentNumber: 1, segmentsCount: 2 })]),
    });
    expect(result.success).toEqual(true);
    for (const segmentNumber of [0, -1]) {
      result = tournamentEngine.setSchedulingProfile({
        schedulingProfile: profile([round(containerId, 1, { segmentNumber, segmentsCount: 2 })]),
      });
      expect(result.error).toEqual(INVALID_VALUES);
    }
  });
});

describe('schedule times', () => {
  const date = DATE;

  it('an omitted average duration is the default 90 minutes, not zero slots', () => {
    const courts = garman.courtGenerator({ startTime: '08:00', endTime: '12:00', count: 1, date });
    const explicit: any = garman.getScheduleTimes({
      startTime: '08:00',
      endTime: '12:00',
      courts,
      date,
      averageMatchUpMinutes: 90,
    });
    const omitted: any = garman.getScheduleTimes({ startTime: '08:00', endTime: '12:00', courts, date });
    expect(explicit.scheduleTimes.length).toBeGreaterThan(0);
    expect(omitted.scheduleTimes).toEqual(explicit.scheduleTimes);
  });

  it('a courts count alone generates its courts', () => {
    const courts = garman.courtGenerator({ startTime: '08:00', endTime: '12:00', count: 2, date });
    const withCourts: any = garman.getScheduleTimes({
      startTime: '08:00',
      endTime: '12:00',
      courts,
      date,
      averageMatchUpMinutes: 90,
    });
    const countOnly: any = garman.getScheduleTimes({
      startTime: '08:00',
      endTime: '12:00',
      courtsCount: 2,
      date,
      averageMatchUpMinutes: 90,
    });
    expect(countOnly.error).toBeUndefined();
    expect(countOnly.scheduleTimes).toEqual(withCourts.scheduleTimes);
  });
});

describe('court grid conflicts', () => {
  it('an issue-free recheck clears the previous issue ids with the issue', () => {
    mocksEngine.generateTournamentRecord({
      venueProfiles: [{ courtsCount: 2 }],
      drawProfiles: [{ drawSize: 4 }],
      startDate: DATE,
      endDate: DATE,
      setState: true,
    });
    let { matchUps } = tournamentEngine.allCompetitionMatchUps({ nextMatchUps: true, inContext: true });
    let result: any = tournamentEngine.proAutoSchedule({ scheduledDate: DATE, matchUps });
    expect(result.success).toEqual(true);
    ({ matchUps } = tournamentEngine.allCompetitionMatchUps({
      matchUpFilters: { scheduledDate: DATE },
      nextMatchUps: true,
      inContext: true,
    }));
    const [first] = matchUps;
    // the state a previous check left on the grid
    first.schedule[SCHEDULE_STATE] = 'CONFLICT';
    first.schedule[SCHEDULE_ISSUE_IDS] = ['previous'];

    result = tournamentEngine.proConflicts({ matchUps });
    expect(result.rowIssues.flat().some(({ matchUpId }) => matchUpId === first.matchUpId)).toEqual(false);
    expect(first.schedule[SCHEDULE_STATE]).toBeUndefined();
    expect(first.schedule[SCHEDULE_ISSUE_IDS]).toBeUndefined();
  });
});

describe('schedule scenarios', () => {
  it('a placement whose schedule is an array is refused', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({ startDate: DATE, endDate: DATE });
    competitionEngine.setState([tournamentRecord]);
    const { tournamentId } = tournamentRecord;
    const result: any = competitionEngine.addScheduleScenario({
      scenario: { scenarioName: 'plan', placements: [{ matchUpId: 'm1', tournamentId, schedule: [] }] },
      tournamentId,
    });
    expect(result.error).toEqual(INVALID_VALUES);
  });
});

describe('auto-scheduling audit', () => {
  it('a date without venues and a venue without rounds count no rounds', () => {
    mocksEngine.generateTournamentRecord({ startDate: DATE, endDate: DATE, setState: true });
    const { tournamentRecord } = tournamentEngine.getTournament();
    const tournamentRecords = { [tournamentRecord.tournamentId]: tournamentRecord };
    const autoSchedulingAudit = {
      schedulingProfile: [{ scheduleDate: DATE }, { scheduleDate: DATE, venues: [{ venueId: VENUE }] }],
      scheduledDates: [DATE],
    };
    auditAutoScheduling({ autoSchedulingAudit, tournamentRecords });
    const audit = tournamentRecord.timeItems.find(({ itemType }) => itemType === AUTO_SCHEDULING_AUDIT);
    expect(audit.itemValue.profileRoundsCount).toEqual(0);
  });
});
