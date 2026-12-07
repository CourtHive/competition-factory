import { getMatchUp, getMatchUps } from '@Assemblies/engines/matchUp/stateMethods';
import { getTournamentRecords } from '@Global/state/globalState';
import { matchUpEngine } from '@Assemblies/engines/matchUp';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants and types
import { INDIVIDUAL, SIGNED_IN, TEAM_PARTICIPANT } from '@Constants/participantConstants';
import { POLICY_TYPE_SANCTIONING, POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { DOUBLES_EVENT, SINGLES_EVENT, TEAM_EVENT } from '@Constants/eventConstants';
import { DECLARED_ATTRIBUTION } from '@Constants/presenceConstants';
import { COMPETITOR, OFFICIAL } from '@Constants/participantRoles';
import { ContactRelationshipEnum } from '@Types/tournamentTypes';
import { UNGROUPED } from '@Constants/entryStatusConstants';
import { DRAFT_STATE } from '@Constants/extensionConstants';
import { BLOCKED } from '@Constants/scheduleConstants';
import { RANKING } from '@Constants/scaleConstants';
import { TEAM } from '@Constants/matchUpTypes';

/**
 * A factory method called without `rollbackOnError` takes no snapshot unless it is a bulk method, so every public
 * mutation must check everything it can refuse before its first write. Each case builds a valid record, then makes one
 * call with input that passes the method's early checks and fails only later, at a point where a method that writes
 * as it goes would already have written. The call must refuse (or throw), and the stored state must be exactly what it
 * was.
 *
 * To cover another method, add a case: `setup` builds the record and returns whatever `call` needs, `call` makes the
 * one public call, and `state` (default: every loaded tournament record) reads what must not change.
 */
export type AuditCase = {
  call: (context: any) => any;
  state?: () => unknown;
  setup: () => any;
  method: string;
  late: string;
};

const recordsState = () => getTournamentRecords();
const matchUpEngineState = () => ({ selected: getMatchUp()?.matchUpId, matchUps: getMatchUps() });

// a copy that later in-place edits cannot reach
const frozen = (value: unknown) => structuredClone(value ?? null);

function invoke(call: () => any) {
  try {
    return call();
  } catch (error) {
    return { error, thrown: true };
  }
}

// a stored record edited the way an import or an earlier write could leave it
function editRecord(edit: (tournamentRecord: any) => void) {
  const { tournamentRecord } = tournamentEngine.getTournament();
  edit(tournamentRecord);
  expect(tournamentEngine.setState(tournamentRecord).success).toEqual(true);
}

const firstDraw = (tournamentRecord: any) => tournamentRecord.events[0].drawDefinitions[0];

function individuals(participantsCount: number): string[] {
  mocksEngine.generateTournamentRecord({ participantsProfile: { participantsCount }, setState: true });
  return tournamentEngine
    .getParticipants({ participantFilters: { participantTypes: [INDIVIDUAL] } })
    .participants.map(({ participantId }) => participantId);
}

function addIndividual(participantRole = COMPETITOR): string {
  const result: any = tournamentEngine.addParticipant({
    participant: {
      person: { standardFamilyName: 'Added', standardGivenName: participantRole },
      participantType: INDIVIDUAL,
      participantRole,
    },
    returnParticipant: true,
  });
  expect(result.success).toEqual(true);
  return result.participant.participantId;
}

function addTeams(rosters: string[][]): string[] {
  const participants = rosters.map((individualParticipantIds, i) => ({
    participantType: TEAM_PARTICIPANT,
    participantRole: COMPETITOR,
    participantName: `Team ${i + 1}`,
    individualParticipantIds,
  }));
  const result: any = tournamentEngine.addParticipants({ participants, returnParticipants: true });
  expect(result.success).toEqual(true);
  return result.participants.map(({ participantId }) => participantId);
}

const courtDayDate = '2024-01-01';

function scheduledTournaments(tournamentsCount = 1) {
  const records = Array.from(
    { length: tournamentsCount },
    () =>
      mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawSize: 4 }],
        venueProfiles: [{ courtsCount: 2 }],
        startDate: courtDayDate,
      }).tournamentRecord,
  );
  tournamentEngine.setState(records);
  return records.map((tournamentRecord) => {
    const { tournamentId } = tournamentRecord;
    const { drawId } = firstDraw(tournamentRecord);
    const courtIds = tournamentRecord.venues!.flatMap(({ courts }) => courts!.map(({ courtId }) => courtId));
    const matchUpIds = tournamentEngine
      .allCompetitionMatchUps()
      .matchUps.filter((matchUp) => matchUp.tournamentId === tournamentId && matchUp.roundNumber === 1)
      .map(({ matchUpId }) => matchUpId);
    return { tournamentId, drawId, courtIds, matchUpIds };
  });
}

// two loaded tournaments that both hold venue `v`, built by `edit`
function linkedVenueRecords(edit: (records: any[]) => void) {
  const records = [1, 2].map(
    () =>
      mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }], startDate: courtDayDate })
        .tournamentRecord,
  );
  edit(records);
  expect(tournamentEngine.setState(records).success).toEqual(true);
  return records;
}

// two loaded tournaments that both hold venue `v` with court `court`, assigned in the records at `assignedIndices`
function sharedVenueAssigned(assignedIndices: number[]) {
  const records = linkedVenueRecords((records) => {
    for (const record of records) {
      record.venues = [{ venueId: 'v', venueName: 'Venue', courts: [{ courtId: 'court', courtName: 'Court' }] }];
    }
  });
  for (const index of assignedIndices) {
    tournamentEngine.setTournamentId(records[index].tournamentId);
    const { drawId, matchUpId } = tournamentEngine.allTournamentMatchUps().matchUps[0];
    const result = tournamentEngine.assignMatchUpCourt({ drawId, matchUpId, courtId: 'court', courtDayDate });
    expect(result.success).toEqual(true);
  }
  return records.map(({ tournamentId }) => tournamentId);
}

const ranking = (eventType: string, scaleValue: number) => ({
  scaleType: RANKING,
  scaleName: 'WTN',
  scaleValue,
  eventType,
});

const FORMAT = 'SET3-S:6/TB7';
const tieFormat = {
  winCriteria: { valueGoal: 2 },
  collectionDefinitions: [
    {
      collectionName: 'Singles',
      matchUpFormat: FORMAT,
      matchUpType: 'SINGLES',
      collectionId: 'c1',
      matchUpCount: 2,
      matchUpValue: 1,
    },
    {
      collectionName: 'Doubles',
      matchUpFormat: FORMAT,
      matchUpType: 'DOUBLES',
      collectionId: 'c2',
      matchUpCount: 1,
      matchUpValue: 1,
    },
  ],
};

function teamDraw(completeAllMatchUps = false) {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 2, eventType: TEAM_EVENT, tieFormat }],
    completeAllMatchUps,
    setState: true,
  });
  const teamMatchUp = tournamentEngine.allTournamentMatchUps({
    matchUpFilters: { matchUpTypes: [TEAM] },
    inContext: true,
  }).matchUps[0];
  return { drawId, teamMatchUp };
}

const doublesInTeamLineUp = (sideIds: string[]) =>
  sideIds.slice(0, 2).map((participantId) => ({
    collectionAssignments: [{ collectionId: 'c2', collectionPosition: 1 }],
    participantId,
  }));

function doublesEvent() {
  const {
    eventIds: [eventId],
  } = mocksEngine.generateTournamentRecord({
    eventProfiles: [{ eventType: DOUBLES_EVENT, category: { ageCategoryCode: 'U10' } }],
    participantsProfile: { participantsCount: 8, participantType: INDIVIDUAL },
    setState: true,
  });
  const ids = tournamentEngine
    .getParticipants({ participantFilters: { participantTypes: [INDIVIDUAL] } })
    .participants.map(({ participantId }) => participantId);
  return { eventId, ids };
}

// methods that once wrote part of a change and then refused
const knownCases: AuditCase[] = [
  {
    method: 'setEntryPositions',
    late: 'a valid first position, then an invalid second one',
    setup: () => {
      const {
        eventIds: [eventId],
      } = mocksEngine.generateTournamentRecord({
        eventProfiles: [{ participantsProfile: { participantsCount: 4 } }],
        setState: true,
      });
      const participantIds = tournamentEngine
        .getEvent({ eventId })
        .event.entries.map(({ participantId }) => participantId);
      return { eventId, participantIds };
    },
    call: ({ eventId, participantIds: [first, second] }) =>
      tournamentEngine.setEntryPositions({
        entryPositions: [
          { participantId: first, entryPosition: 3 },
          { participantId: second, entryPosition: 1.5 },
        ],
        eventId,
      }),
  },
  {
    method: 'modifyEvent',
    late: 'valid date changes with an invalid entry profile',
    setup: () => {
      const { eventIds, tournamentRecord } = mocksEngine.generateTournamentRecord({
        eventProfiles: [{ participantsProfile: { participantsCount: 4 } }],
        setState: true,
      });
      return { eventId: eventIds[0], startDate: tournamentRecord.startDate };
    },
    call: ({ eventId, startDate }) =>
      tournamentEngine.modifyEvent({
        eventUpdates: { startDate, endDate: startDate, entryProfile: { notAKnownKey: 1 } as any },
        eventId,
      }),
  },
  {
    method: 'bulkUpdateCourtAssignments',
    late: 'a valid assignment in one tournament, then an unknown matchUp in another',
    setup: () => scheduledTournaments(2),
    call: ([first, second]) =>
      tournamentEngine.bulkUpdateCourtAssignments({
        courtAssignments: [
          { ...first, matchUpId: first.matchUpIds[0], courtId: first.courtIds[0] },
          { ...second, matchUpId: 'unknown', courtId: second.courtIds[0] },
        ],
        courtDayDate,
      }),
  },
  {
    method: 'matchUpScheduleChange',
    late: 'a known source swapped with an unknown target',
    setup: () => {
      const [context] = scheduledTournaments();
      const { drawId, courtIds, matchUpIds } = context;
      const result = tournamentEngine.assignMatchUpCourt({
        matchUpId: matchUpIds[0],
        courtId: courtIds[0],
        courtDayDate,
        drawId,
      });
      expect(result.success).toEqual(true);
      return context;
    },
    call: ({ tournamentId, drawId, courtIds, matchUpIds }) =>
      tournamentEngine.matchUpScheduleChange({
        sourceMatchUpContextIds: { tournamentId, drawId, matchUpId: matchUpIds[0] },
        targetMatchUpContextIds: { tournamentId, drawId, matchUpId: 'unknown' },
        sourceCourtId: courtIds[0],
        targetCourtId: courtIds[1],
        courtDayDate,
      }),
  },
  {
    method: 'setMatchUpFormat',
    late: 'a draw format change naming a structure the draw does not hold',
    setup: () =>
      mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8, matchUpFormat: FORMAT }], setState: true }),
    call: ({ drawIds: [drawId] }) =>
      tournamentEngine.setMatchUpFormat({ matchUpFormat: 'SET1-S:8/TB7', structureIds: ['unknown'], drawId }),
  },
  {
    method: 'addCourtGridBooking',
    late: 'a nonempty date that is not a date',
    setup: () => {
      tournamentEngine.newTournamentRecord();
      const { venue } = tournamentEngine.addVenue({ venue: { venueName: 'Venue' } });
      const { court } = tournamentEngine.addCourt({
        court: { courtName: 'Court 1', dateAvailability: [{ startTime: '08:00', endTime: '20:00' }] },
        venueId: venue.venueId,
      });
      return { courtId: court.courtId };
    },
    call: ({ courtId }) =>
      tournamentEngine.addCourtGridBooking({
        scheduledDate: 'not-a-date',
        bookingType: BLOCKED,
        courtOrder: 1,
        courtId,
      }),
  },
  {
    method: 'scaledTeamAssignment',
    late: 'a valid entrant, then a blank one, with rosters to clear',
    setup: () => {
      const ids = individuals(6);
      return { ids, teamParticipantIds: addTeams([[ids[0]], [ids[1]]]) };
    },
    call: ({ ids, teamParticipantIds }) =>
      tournamentEngine.scaledTeamAssignment({
        scaledParticipants: [
          { participantId: ids[2], scaleValue: 1 },
          { participantId: '', scaleValue: 2 },
        ],
        teamParticipantIds,
      }),
  },
  {
    method: 'setParticipantScaleItems',
    late: 'a valid individual ranking, then a singles ranking for a team',
    setup: () => {
      const ids = individuals(4);
      const [teamParticipantId] = addTeams([ids.slice(1)]);
      return { individualId: ids[0], teamParticipantId };
    },
    call: ({ individualId, teamParticipantId }) =>
      tournamentEngine.setParticipantScaleItems({
        scaleItemsWithParticipantIds: [
          { participantId: individualId, scaleItems: [ranking(SINGLES_EVENT, 10)] },
          { participantId: teamParticipantId, scaleItems: [ranking(SINGLES_EVENT, 11)] },
        ],
      }),
  },
  {
    method: 'resetVoluntaryConsolationStructure',
    late: 'a draw that has no voluntary consolation structure to reset',
    setup: () => mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8 }], setState: true }),
    call: ({ drawIds: [drawId] }) =>
      tournamentEngine.resetVoluntaryConsolationStructure({ drawId, resetEntries: true }),
  },
  {
    method: 'removePolicy',
    late: 'a policy held by the first loaded tournament but not by the second',
    setup: () => {
      const policyDefinitions = { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } };
      const first = mocksEngine.generateTournamentRecord({ policyDefinitions }).tournamentRecord;
      const second = mocksEngine.generateTournamentRecord().tournamentRecord;
      tournamentEngine.setState([first, second]);
    },
    call: () => tournamentEngine.removePolicy({ policyType: POLICY_TYPE_SCORING }),
  },
  {
    method: 'resolveDraftPositions',
    late: 'a draft tier naming a participant who is not in the tournament',
    setup: () => {
      const {
        tournamentRecord,
        drawIds: [drawId],
      } = mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawSize: 8, participantsCount: 8, seedsCount: 2, automated: { seedsOnly: true } }],
        participantsProfile: { participantsCount: 8 },
      });
      tournamentEngine.setState(tournamentRecord);
      expect(tournamentEngine.initializeDraft({ drawId, tierCount: 2, preferencesCount: 3 }).success).toEqual(true);
      editRecord((record) => {
        const drawDefinition = firstDraw(record);
        const draftState =
          drawDefinition.draftState ?? drawDefinition.extensions?.find(({ name }) => name === DRAFT_STATE)?.value;
        draftState.tiers[0].participantIds[0] = 'not-a-participant';
      });
      return { drawId };
    },
    call: ({ drawId }) => tournamentEngine.resolveDraftPositions({ drawId }),
  },
  {
    method: 'matchUpEngine.setState',
    late: 'a list holding a valid match and then a null entry',
    setup: () => {
      matchUpEngine.reset();
      matchUpEngine.setState({ matchUpId: 'stored', drawId: 'draw', sides: [] } as any);
    },
    call: () => matchUpEngine.setState([{ matchUpId: 'a', drawId: 'draw', sides: [] }, null] as any),
    state: matchUpEngineState,
  },
];

// other public mutations that loop over their input or over loaded tournaments, given input that fails late
const examinedCases: AuditCase[] = [
  {
    method: 'applyLineUps',
    late: 'a lineUp that adds a doubles pair, then one that is not a list',
    setup: () => {
      const { drawId, teamMatchUp } = teamDraw();
      const sideIds = teamMatchUp.sides[0].participant.individualParticipantIds;
      return { drawId, matchUpId: teamMatchUp.matchUpId, sideIds };
    },
    call: ({ drawId, matchUpId, sideIds }) =>
      tournamentEngine.applyLineUps({ lineUps: [doublesInTeamLineUp(sideIds), 'not a lineUp'], matchUpId, drawId }),
  },
  {
    method: 'applyLineUps',
    late: "a lineUp that adds a doubles pair, then one pairing the other side with this side's player",
    setup: () => {
      const { drawId, teamMatchUp } = teamDraw();
      const [own, other] = teamMatchUp.sides.map(({ participant }) => participant.individualParticipantIds);
      return { drawId, matchUpId: teamMatchUp.matchUpId, own, other };
    },
    call: ({ drawId, matchUpId, own, other }) =>
      tournamentEngine.applyLineUps({
        lineUps: [doublesInTeamLineUp(own), doublesInTeamLineUp([other[0], own[2]])],
        matchUpId,
        drawId,
      }),
  },
  {
    method: 'modifyTieFormat',
    late: "a matchUp's collections replaced after that matchUp is complete",
    setup: () => teamDraw(true),
    call: ({ drawId, teamMatchUp }) =>
      tournamentEngine.modifyTieFormat({
        modifiedTieFormat: {
          ...tieFormat,
          collectionDefinitions: [
            { ...tieFormat.collectionDefinitions[1], collectionName: 'Pairs' },
            { ...tieFormat.collectionDefinitions[0], matchUpCount: 1 },
          ],
        } as any,
        matchUpId: teamMatchUp.matchUpId,
        drawId,
      }),
  },
  {
    method: 'setPositionAssignments',
    late: 'a valid position, then a participant the draw does not hold',
    setup: () => {
      const {
        drawIds: [drawId],
      } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4, automated: false }], setState: true });
      const { drawDefinition } = tournamentEngine.getEvent({ drawId });
      const participantIds = drawDefinition.entries.map(({ participantId }) => participantId);
      return { drawId, structureId: drawDefinition.structures[0].structureId, participantIds };
    },
    call: ({ drawId, structureId, participantIds }) =>
      tournamentEngine.setPositionAssignments({
        structurePositionAssignments: [
          {
            positionAssignments: [
              { drawPosition: 1, participantId: participantIds[0] },
              { drawPosition: 2, participantId: 'unknown' },
            ],
            structureId,
          },
        ],
        drawId,
      } as any),
  },
  {
    method: 'addMatchUpScheduleItems',
    late: 'a valid date, time and start time, then an end time before the start',
    setup: () => {
      const {
        drawIds: [drawId],
      } = mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawSize: 4 }],
        startDate: courtDayDate,
        setState: true,
      });
      return { drawId, matchUpId: tournamentEngine.allTournamentMatchUps().matchUps[0].matchUpId };
    },
    call: ({ drawId, matchUpId }) =>
      tournamentEngine.addMatchUpScheduleItems({
        schedule: { scheduledDate: courtDayDate, scheduledTime: '10:00', startTime: '10:00', endTime: '09:00' },
        matchUpId,
        drawId,
      } as any),
  },
  {
    method: 'addEventEntries',
    late: 'a valid participant, then an unknown one',
    setup: () => {
      const { eventIds } = mocksEngine.generateTournamentRecord({
        participantsProfile: { participantsCount: 4 },
        eventProfiles: [{}],
        setState: true,
      });
      return { eventId: eventIds[0], ids: tournamentEngine.getParticipants().participants.map((p) => p.participantId) };
    },
    call: ({ eventId, ids }) => tournamentEngine.addEventEntries({ eventId, participantIds: [ids[0], 'unknown'] }),
  },
  {
    method: 'removeEventEntries',
    late: 'an unplaced entry, then an entry placed in the draw',
    setup: () => {
      const {
        eventIds: [eventId],
      } = mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawSize: 4, participantsCount: 3 }],
        participantsProfile: { participantsCount: 6 },
        setState: true,
      });
      const { event } = tournamentEngine.getEvent({ eventId });
      const placed = event.drawDefinitions[0].structures[0].positionAssignments
        .map(({ participantId }) => participantId)
        .filter(Boolean);
      const unplaced = event.entries.map(({ participantId }) => participantId).find((id) => !placed.includes(id));
      return { eventId, participantIds: [unplaced, placed[0]] };
    },
    call: ({ eventId, participantIds }) => tournamentEngine.removeEventEntries({ eventId, participantIds }),
  },
  {
    method: 'deleteParticipants',
    late: 'an unplaced participant, then one placed in a draw',
    setup: () => {
      const {
        eventIds: [eventId],
      } = mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawSize: 4, participantsCount: 3 }],
        participantsProfile: { participantsCount: 6 },
        setState: true,
      });
      const { event } = tournamentEngine.getEvent({ eventId });
      const placed = event.drawDefinitions[0].structures[0].positionAssignments
        .map(({ participantId }) => participantId)
        .filter(Boolean);
      const unplaced = tournamentEngine
        .getParticipants()
        .participants.map(({ participantId }) => participantId)
        .find((id) => !placed.includes(id));
      return { participantIds: [unplaced, placed[0]] };
    },
    call: ({ participantIds }) => tournamentEngine.deleteParticipants({ participantIds }),
  },
  {
    method: 'addParticipants',
    late: 'a valid individual, then a pair of one unknown individual',
    setup: () => individuals(2),
    call: () =>
      tournamentEngine.addParticipants({
        participants: [
          {
            person: { standardFamilyName: 'New', standardGivenName: 'Player' },
            participantType: INDIVIDUAL,
            participantRole: COMPETITOR,
          },
          { participantType: 'PAIR', participantRole: COMPETITOR, individualParticipantIds: ['unknown'] },
        ] as any,
      }),
  },
  {
    method: 'addIndividualParticipantIds',
    late: 'a valid individual, then an unknown one',
    setup: () => {
      const ids = individuals(4);
      return { ids, groupingParticipantId: addTeams([[]])[0] };
    },
    call: ({ ids, groupingParticipantId }) =>
      tournamentEngine.addIndividualParticipantIds({
        individualParticipantIds: [ids[0], 'unknown'],
        groupingParticipantId,
      }),
  },
  {
    method: 'addPersons',
    late: 'two new persons paired, then a person paired with itself',
    setup: () => individuals(2),
    call: () =>
      tournamentEngine.addPersons({
        persons: [
          { personId: 'p1', standardFamilyName: 'A', standardGivenName: 'A', pairedPersons: [{ personId: 'p2' }] },
          { personId: 'p2', standardFamilyName: 'B', standardGivenName: 'B' },
          { personId: 'p3', standardFamilyName: 'C', standardGivenName: 'C', pairedPersons: [{ personId: 'p3' }] },
        ],
      } as any),
  },
  {
    method: 'modifyCourtAvailability',
    late: 'a valid availability, then one whose date is not a date',
    setup: () => {
      const { tournamentRecord } = mocksEngine.generateTournamentRecord({
        venueProfiles: [{ courtsCount: 1 }],
        setState: true,
      });
      return { courtId: tournamentRecord.venues![0].courts![0].courtId };
    },
    call: ({ courtId }) =>
      tournamentEngine.modifyCourtAvailability({
        dateAvailability: [
          { date: courtDayDate, startTime: '08:00', endTime: '20:00' },
          { date: 'not-a-date', startTime: '08:00', endTime: '20:00' },
        ],
        courtId,
      } as any),
  },
  {
    method: 'setTournamentDates',
    late: 'a valid start date with an end date that is not a date',
    setup: () =>
      mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawSize: 4 }],
        startDate: courtDayDate,
        endDate: '2024-01-07',
        setState: true,
      }),
    call: () => tournamentEngine.setTournamentDates({ startDate: '2024-01-02', endDate: 'not-a-date' } as any),
  },
  {
    method: 'setEventDates',
    late: 'a valid start date with an end date outside the tournament',
    setup: () =>
      mocksEngine.generateTournamentRecord({
        eventProfiles: [{}],
        startDate: courtDayDate,
        endDate: '2024-01-07',
        setState: true,
      }),
    call: ({ eventIds: [eventId] }) =>
      tournamentEngine.setEventDates({ startDate: '2024-01-02', endDate: '2025-01-01', eventId }),
  },
  {
    method: 'attachPolicies',
    late: 'two loaded tournaments, a valid policy and then an invalid one',
    setup: () => tournamentEngine.setState([1, 2].map(() => mocksEngine.generateTournamentRecord().tournamentRecord)),
    call: () =>
      tournamentEngine.attachPolicies({
        policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false }, bogus: 5 } as any,
      }),
  },
  {
    method: 'linkTournaments',
    late: 'two loaded tournaments and an unknown one',
    setup: () => {
      const records = [1, 2].map(() => mocksEngine.generateTournamentRecord().tournamentRecord);
      tournamentEngine.setState(records);
      return records.map(({ tournamentId }) => tournamentId);
    },
    call: (tournamentIds) => tournamentEngine.linkTournaments({ tournamentIds: [...tournamentIds, 'unknown'] } as any),
  },
];

// a collection replaced across a draw whose only TEAM matchUp is complete: no matchUp may lose the old collection
const tieFormatCases: AuditCase[] = [
  {
    method: 'modifyTieFormat',
    late: 'a draw collection added, then a collection removed that no matchUp in the draw may lose',
    setup: () => teamDraw(true),
    call: ({ drawId }) =>
      tournamentEngine.modifyTieFormat({
        modifiedTieFormat: {
          ...tieFormat,
          collectionDefinitions: [
            { collectionId: 'c3', collectionName: 'More', matchUpType: 'SINGLES', matchUpCount: 2, matchUpValue: 1 },
            tieFormat.collectionDefinitions[1],
          ],
        } as any,
        drawId,
      }),
  },
];

// the pair being replaced also plays in a team lineup, so it cannot be deleted once replaced
const pairCases: AuditCase[] = [
  {
    method: 'modifyPairAssignment',
    late: 'a replacement pair to add, for a pair that still plays in a team lineup',
    setup: () => {
      const { teamMatchUp } = teamDraw(true);
      const doubles = teamMatchUp.tieMatchUps.find(({ collectionId }) => collectionId === 'c2');
      const [pairId, otherPairId] = doubles.sides.map(({ participantId }) => participantId);
      const replacementId = addIndividual();
      const { event } = tournamentEngine.addEvent({ event: { eventName: 'Doubles', eventType: DOUBLES_EVENT } });
      const { eventId } = event;
      expect(tournamentEngine.addEventEntries({ eventId, participantIds: [pairId, otherPairId] }).success).toEqual(
        true,
      );
      expect(
        tournamentEngine.addEventEntries({ eventId, participantIds: [replacementId], entryStatus: UNGROUPED }).success,
      ).toEqual(true);
      const [, existingId] = tournamentEngine.findParticipant({ participantId: pairId }).participant
        .individualParticipantIds;
      return { eventId, pairId, existingId, replacementId };
    },
    call: ({ eventId, pairId, existingId, replacementId }) =>
      tournamentEngine.modifyPairAssignment({
        replacementIndividualParticipantId: replacementId,
        existingIndividualParticipantId: existingId,
        participantId: pairId,
        eventId,
      }),
  },
];

// whether an attester is accepted depends on each participant's role
const signInCases: AuditCase[] = [
  {
    method: 'modifyParticipantsSignInStatus',
    late: 'a competitor the attester may sign in, then an official it may not',
    setup: () => {
      const ids = individuals(4);
      editRecord((record) => {
        const attribution = { allowedRelationships: [ContactRelationshipEnum.SELF], onInvalid: 'reject' };
        const presence = { OFFICIAL: { signIn: { expectation: 'advisory', attribution } } };
        record.extensions = [
          ...(record.extensions ?? []),
          { name: 'appliedPolicies', value: { [POLICY_TYPE_SANCTIONING]: { policyName: 'audit', presence } } },
        ];
      });
      return { participantIds: [ids[0], addIndividual(OFFICIAL)] };
    },
    call: ({ participantIds }) =>
      tournamentEngine.modifyParticipantsSignInStatus({
        attributedTo: {
          relationship: ContactRelationshipEnum.PARENT,
          attributionType: DECLARED_ATTRIBUTION,
          name: 'A. Parent',
        } as any,
        signInState: SIGNED_IN,
        participantIds,
      }),
  },
];

// a venue held by more than one loaded tournament, or more than one venue in a call
const venueCases: AuditCase[] = [
  {
    method: 'addVenue',
    late: 'two loaded tournaments, the second already holding the venueId',
    setup: () =>
      linkedVenueRecords(([, second]) => {
        second.venues = [{ venueId: 'v', venueName: 'Venue' }];
      }),
    call: () => tournamentEngine.addVenue({ venue: { venueId: 'v', venueName: 'Venue' } }),
  },
  {
    method: 'deleteVenues',
    late: 'a venue with nothing scheduled, then one with a scheduled matchUp',
    setup: () => {
      const {
        tournamentRecord,
        drawIds: [drawId],
      } = mocksEngine.generateTournamentRecord({
        venueProfiles: [{ courtsCount: 1 }, { courtsCount: 1 }],
        drawProfiles: [{ drawSize: 4 }],
        startDate: courtDayDate,
        setState: true,
      });
      const [free, busy] = tournamentRecord.venues!;
      const { matchUpId } = tournamentEngine.allTournamentMatchUps().matchUps[0];
      const courtId = busy.courts![0].courtId;
      expect(tournamentEngine.assignMatchUpCourt({ drawId, matchUpId, courtId, courtDayDate }).success).toEqual(true);
      return { venueIds: [free.venueId, busy.venueId] };
    },
    call: ({ venueIds }) => tournamentEngine.deleteVenues({ venueIds }),
  },
  {
    method: 'deleteVenue',
    late: 'two loaded tournaments holding the venue, a court assigned in the second only',
    setup: () => sharedVenueAssigned([1]),
    call: () => tournamentEngine.deleteVenue({ venueId: 'v' }),
  },
];

// the pair's entry is refused only once the new pair exists
const entryPairCases: AuditCase[] = [
  {
    method: 'addEventEntryPairs',
    late: 'a new pair whose entry the event category refuses',
    setup: () => doublesEvent(),
    call: ({ eventId, ids }) =>
      tournamentEngine.addEventEntryPairs({ participantIdPairs: [[ids[0], ids[1]]], enforceCategory: true, eventId }),
  },
];

// courts added to a venue that more than one loaded tournament holds
const courtCases: AuditCase[] = [
  {
    method: 'addCourts',
    late: 'two loaded tournaments, the second already holding the courtId',
    setup: () =>
      linkedVenueRecords(([first, second]) => {
        first.venues = [{ venueId: 'v', venueName: 'Venue' }];
        second.venues = [{ venueId: 'v', venueName: 'Venue', courts: [{ courtId: 'taken', courtName: 'Taken' }] }];
      }),
    call: () => tournamentEngine.addCourts({ venueId: 'v', courtsCount: 1, courtIds: ['taken'] }),
  },
];

// late refusals of a seeding batch, a tieFormat batch, a dual's tally and an outcome's cascade
const followUpCases: AuditCase[] = [
  {
    method: 'assignSeedPositions',
    late: 'a valid seed, then a seed for a participant the tournament does not hold',
    setup: () => {
      const {
        drawIds: [drawId],
      } = mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawSize: 8, seedsCount: 2, automated: false }],
        setState: true,
      });
      const { drawDefinition } = tournamentEngine.getEvent({ drawId });
      const structureId = drawDefinition.structures[0].structureId;
      return { drawId, structureId, participantId: drawDefinition.entries[0].participantId };
    },
    call: ({ drawId, structureId, participantId }) =>
      tournamentEngine.assignSeedPositions({
        assignments: [
          { seedNumber: 1, participantId },
          { seedNumber: 2, participantId: 'unknown' },
        ],
        structureId,
        drawId,
      }),
  },
  {
    method: 'modifyTieFormat',
    late: "a collection renamed, then one given a gender the event's gender does not admit",
    setup: () => {
      const {
        drawIds: [drawId],
      } = mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawSize: 2, eventType: TEAM_EVENT, tieFormat, gender: 'MALE' }],
        setState: true,
      });
      return { drawId };
    },
    call: ({ drawId }) =>
      tournamentEngine.modifyTieFormat({
        modifiedTieFormat: {
          ...tieFormat,
          collectionDefinitions: [
            { ...tieFormat.collectionDefinitions[0], collectionName: 'Renamed' },
            { ...tieFormat.collectionDefinitions[1], gender: 'FEMALE' },
          ],
        } as any,
        drawId,
      }),
  },
  {
    method: 'modifyTieFormat',
    late: "a collection renamed, then a collection added with a gender the event's gender does not admit",
    setup: () => {
      const {
        drawIds: [drawId],
      } = mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawSize: 2, eventType: TEAM_EVENT, tieFormat, gender: 'MALE' }],
        setState: true,
      });
      return { drawId };
    },
    call: ({ drawId }) =>
      tournamentEngine.modifyTieFormat({
        modifiedTieFormat: {
          winCriteria: { valueGoal: 3 },
          collectionDefinitions: [
            { ...tieFormat.collectionDefinitions[0], collectionName: 'Renamed' },
            tieFormat.collectionDefinitions[1],
            {
              collectionId: 'c3',
              collectionName: 'X',
              matchUpType: 'SINGLES',
              matchUpCount: 1,
              matchUpValue: 1,
              gender: 'FEMALE',
            },
          ],
        } as any,
        drawId,
      }),
  },
  {
    method: 'updateTieMatchUpScore',
    late: 'a round robin dual whose stored group holds no positionAssignments, so its tally refuses',
    setup: () => {
      const {
        drawIds: [drawId],
      } = mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawSize: 4, eventType: TEAM_EVENT, drawType: 'ROUND_ROBIN', tieFormat }],
        setState: true,
      });
      editRecord((tournamentRecord) => {
        for (const group of firstDraw(tournamentRecord).structures[0].structures) delete group.positionAssignments;
      });
      const dual = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { matchUpTypes: [TEAM] } }).matchUps[0];
      return { drawId, matchUpId: dual.matchUpId };
    },
    call: ({ drawId, matchUpId }) => tournamentEngine.updateTieMatchUpScore({ drawId, matchUpId }),
  },
  {
    method: 'setMatchUpStatus',
    late: 'a first-round result whose winner goes on to a stored second round holding no roundNumber',
    setup: () => {
      const {
        drawIds: [drawId],
      } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }], setState: true });
      editRecord((tournamentRecord) => {
        for (const matchUp of firstDraw(tournamentRecord).structures[0].matchUps)
          if (matchUp.roundNumber === 2) delete matchUp.roundNumber;
      });
      const first = tournamentEngine.allTournamentMatchUps().matchUps.find(({ roundNumber }) => roundNumber === 1);
      return { drawId, matchUpId: first.matchUpId };
    },
    call: ({ drawId, matchUpId }) =>
      tournamentEngine.setMatchUpStatus({
        outcome: mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 }).outcome,
        matchUpId,
        drawId,
      }),
  },
];

describe('a public mutation that refuses leaves the stored state as it was', () => {
  const cases = [
    ...knownCases,
    ...examinedCases,
    ...tieFormatCases,
    ...pairCases,
    ...signInCases,
    ...venueCases,
    ...entryPairCases,
    ...courtCases,
    ...followUpCases,
  ];
  for (const { method, late, setup, call, state = recordsState } of cases) {
    it(`${method}: ${late}`, () => {
      const context = setup();
      const before = frozen(state());
      const result = invoke(() => call(context));
      expect(result?.error).toBeDefined();
      expect(frozen(state())).toEqual(before);
    });
  }
});

describe('courts added to a venue that linked tournaments share', () => {
  it("store the same courtIds in each record and leave the caller's list as given", () => {
    linkedVenueRecords((records) => {
      for (const record of records) record.venues = [{ venueId: 'v', venueName: 'Venue' }];
    });
    const courtIds = ['first', 'second'];
    const result: any = tournamentEngine.addCourts({ venueId: 'v', courtsCount: 2, courtIds });
    expect(result.success).toEqual(true);
    expect(courtIds).toEqual(['first', 'second']);
    const records: any = getTournamentRecords();
    for (const record of Object.values(records) as any[]) {
      expect(record.venues[0].courts.map(({ courtId }) => courtId)).toEqual(['first', 'second']);
    }
  });
});

describe('a venue that linked tournaments share', () => {
  it('is deleted with force from every record, each unscheduling its own matchUps', () => {
    const tournamentIds = sharedVenueAssigned([0, 1]);
    const result: any = tournamentEngine.deleteVenue({ venueId: 'v', force: true });
    expect(result.success).toEqual(true);
    const records: any = getTournamentRecords();
    for (const tournamentId of tournamentIds) expect(records[tournamentId].venues).toEqual([]);
    const courtIds = tournamentEngine.allCompetitionMatchUps().matchUps.map(({ schedule }) => schedule?.courtId);
    expect(courtIds.filter(Boolean)).toEqual([]);
  });
});
