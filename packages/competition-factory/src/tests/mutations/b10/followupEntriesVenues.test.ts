import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { getTournamentRecords } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';
import { globalState } from '../../..';

// constants
import { MODIFY_MATCHUP, MODIFY_TOURNAMENT_DETAIL } from '@Constants/topicConstants';
import { DIRECT_ACCEPTANCE } from '@Constants/entryStatusConstants';
import { TEAM_EVENT } from '@Constants/eventConstants';
import {
  COURT_NOT_FOUND,
  DRAW_DEFINITION_NOT_FOUND,
  EVENT_NOT_FOUND,
  INVALID_DATE,
  INVALID_ENTRY_STATUS,
  INVALID_STAGE,
  INVALID_GENDER,
  INVALID_TIE_FORMAT,
  INVALID_VALUES,
  MISSING_ROUND_NUMBER,
  PARTICIPANT_NOT_FOUND,
  STRUCTURE_NOT_FOUND,
  VENUE_NOT_FOUND,
} from '@Constants/errorConditionConstants';

const { USTA_BREWER_CUP } = tieFormatConstants;

// a copy that later in-place edits cannot reach
const recordsState = () => structuredClone(getTournamentRecords());

// a stored record edited the way an import or an earlier write could leave it
const editRecord = (edit: (tournamentRecord: any) => void) => {
  const { tournamentRecord } = tournamentEngine.getTournament();
  edit(tournamentRecord);
  expect(tournamentEngine.setState(tournamentRecord).success).toEqual(true);
};

const FORMAT = 'SET3-S:6/TB7';
const twoCollections = {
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

function unenteredParticipantIds() {
  const { participants } = tournamentEngine.getParticipants();
  const { event } = tournamentEngine.getEvent({ eventId: tournamentEngine.getEvents().events[0].eventId });
  const entered = new Set(event.entries.map(({ participantId }) => participantId));
  return participants.map(({ participantId }) => participantId).filter((id) => !entered.has(id));
}

describe('addEventEntries refuses invalid values before writing', () => {
  const setup = () => {
    const {
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({
      participantsProfile: { participantsCount: 20 },
      eventProfiles: [{ participantsProfile: { participantsCount: 8 } }],
      setState: true,
    });
    return { eventId, participantIds: unenteredParticipantIds().slice(0, 2) };
  };

  it('refuses an unrecognised entryStatus', () => {
    const { eventId, participantIds } = setup();
    const before = recordsState();
    const result: any = tournamentEngine.addEventEntries({ entryStatus: 'BOGUS', participantIds, eventId });
    expect(result.error).toEqual(INVALID_ENTRY_STATUS);
    expect(recordsState()).toEqual(before);
  });

  it('refuses an unrecognised entryStage', () => {
    const { eventId, participantIds } = setup();
    const before = recordsState();
    const result: any = tournamentEngine.addEventEntries({ entryStage: 'BOGUS', participantIds, eventId });
    expect(result.error).toEqual(INVALID_STAGE);
    expect(recordsState()).toEqual(before);
  });

  it('refuses a drawId that names no draw or flight of the event', () => {
    const { eventId, participantIds } = setup();
    const before = recordsState();
    const result: any = tournamentEngine.addEventEntries({ drawId: 'no-such-draw', participantIds, eventId });
    expect(result.error).toEqual(DRAW_DEFINITION_NOT_FOUND);
    expect(recordsState()).toEqual(before);
  });

  it('still adds with a recognised status and stage', () => {
    const { eventId, participantIds } = setup();
    const result: any = tournamentEngine.addEventEntries({
      entryStatus: DIRECT_ACCEPTANCE,
      entryStage: 'MAIN',
      participantIds,
      eventId,
    });
    expect(result.success).toEqual(true);
    expect(result.addedEntriesCount).toEqual(2);
  });

  it('addEventEntryPairs refuses an unrecognised entryStatus before creating pairs', () => {
    const {
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({
      participantsProfile: { participantsCount: 8 },
      eventProfiles: [{ eventType: 'DOUBLES' }],
      setState: true,
    });
    const individualIds = tournamentEngine
      .getParticipants({ participantFilters: { participantTypes: ['INDIVIDUAL'] } })
      .participants.map(({ participantId }) => participantId);
    const before = recordsState();
    const result: any = tournamentEngine.addEventEntryPairs({
      participantIdPairs: [individualIds.slice(0, 2)],
      entryStatus: 'BOGUS',
      allowDuplicateParticipantIdPairs: true,
      eventId,
    });
    expect(result.error).toEqual(INVALID_ENTRY_STATUS);
    expect(recordsState()).toEqual(before);
  });
});

describe('assignSeedPositions', () => {
  const setup = () => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 16, seedsCount: 4, automated: false }],
      setState: true,
    });
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const structureId = drawDefinition.structures[0].structureId;
    const participantIds = drawDefinition.entries.map(({ participantId }) => participantId);
    return { drawId, structureId, participantIds };
  };

  it('refuses an assignment naming an unknown participant, writing nothing', () => {
    const { drawId, structureId, participantIds } = setup();
    const before = recordsState();
    const result: any = tournamentEngine.assignSeedPositions({
      assignments: [
        { seedNumber: 1, participantId: participantIds[0] },
        { seedNumber: 2, participantId: 'no-such-participant' },
      ],
      structureId,
      drawId,
    });
    expect(result.error).toEqual(PARTICIPANT_NOT_FOUND);
    expect(recordsState()).toEqual(before);
  });

  it('refuses an unknown participant even when the seedNumber is beyond the seed limit', () => {
    const { drawId, structureId, participantIds } = setup();
    const before = recordsState();
    const result: any = tournamentEngine.assignSeedPositions({
      assignments: [
        { seedNumber: 1, participantId: participantIds[0] },
        { seedNumber: 9, participantId: 'no-such-participant' },
      ],
      structureId,
      drawId,
    });
    expect(result.error).toEqual(PARTICIPANT_NOT_FOUND);
    expect(recordsState()).toEqual(before);
  });
});

describe('unknown ids are refused, not skipped', () => {
  const venueSetup = () => {
    const {
      venueIds: [venueId],
    } = mocksEngine.generateTournamentRecord({
      venueProfiles: [{ courtsCount: 2 }],
      setState: true,
    });
    const { venue } = tournamentEngine.findVenue({ venueId });
    return { venueId, courtIds: venue.courts.map(({ courtId }) => courtId) };
  };

  it('disableCourts refuses an unknown courtId before disabling any court', () => {
    const { courtIds } = venueSetup();
    const before = recordsState();
    const result: any = tournamentEngine.disableCourts({ courtIds: [courtIds[0], 'no-such-court'] });
    expect(result.error).toEqual(COURT_NOT_FOUND);
    expect(recordsState()).toEqual(before);
  });

  it('disableVenues refuses an unknown venueId before disabling any venue', () => {
    const { venueId } = venueSetup();
    const before = recordsState();
    const result: any = tournamentEngine.disableVenues({ venueIds: [venueId, 'no-such-venue'] });
    expect(result.error).toEqual(VENUE_NOT_FOUND);
    expect(recordsState()).toEqual(before);
  });

  it('renameStructures refuses an unknown structureId before renaming any structure', () => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }], setState: true });
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const structureId = drawDefinition.structures[0].structureId;
    const before = recordsState();
    const result: any = tournamentEngine.renameStructures({
      structureDetails: [
        { structureId, structureName: 'Renamed' },
        { structureId: 'no-such-structure', structureName: 'Other' },
      ],
      drawId,
    });
    expect(result.error).toEqual(STRUCTURE_NOT_FOUND);
    expect(recordsState()).toEqual(before);
  });

  it('deleteEvents refuses an unknown eventId before deleting any event', () => {
    const {
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({ eventProfiles: [{}], setState: true });
    const before = recordsState();
    const result: any = tournamentEngine.deleteEvents({ eventIds: [eventId, 'no-such-event'] });
    expect(result.error).toEqual(EVENT_NOT_FOUND);
    expect(recordsState()).toEqual(before);
  });

  it('modifyEntriesStatus at event scope refuses an unknown participantId before writing', () => {
    const {
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({
      eventProfiles: [{ participantsProfile: { participantsCount: 8 } }],
      setState: true,
    });
    const { event } = tournamentEngine.getEvent({ eventId });
    const before = recordsState();
    const result: any = tournamentEngine.modifyEntriesStatus({
      participantIds: [event.entries[0].participantId, 'no-such-participant'],
      entryStatus: 'ALTERNATE',
      eventId,
    });
    expect(result.error).toEqual(PARTICIPANT_NOT_FOUND);
    expect(recordsState()).toEqual(before);
  });
});

describe('clearScheduledMatchUps', () => {
  it('refuses a scheduledDate that is not a date', () => {
    mocksEngine.generateTournamentRecord({ setState: true });
    const result: any = tournamentEngine.clearScheduledMatchUps({ scheduledDates: ['bad'] });
    expect(result.error).toEqual(INVALID_DATE);
  });
});

describe('setEventDisplay', () => {
  it('does not mutate the caller displaySettings', () => {
    const {
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({ eventProfiles: [{}], setState: true });
    const attributes = { courtName: true };
    const displaySettings: any = {
      draws: {
        default: {
          scheduleDetails: [
            { attributes, dates: ['2024-01-01'] },
            { attributes: { ...attributes }, dates: ['2024-01-02'] },
          ],
        },
      },
    };
    const snapshot = structuredClone(displaySettings);
    const result: any = tournamentEngine.setEventDisplay({ displaySettings, eventId });
    expect(result.success).toEqual(true);
    expect(displaySettings).toEqual(snapshot);
    const stored = tournamentEngine
      .getEvent({ eventId })
      .event.timeItems.find(({ itemType }) => itemType.includes('PUBLISH'));
    expect(JSON.stringify(stored)).toContain('2024-01-02');
  });
});

describe('bulkRescheduleMatchUps', () => {
  it('reports a matchUp a shift would move past the tournament end in notRescheduled', () => {
    const startDate = '2024-01-01';
    const endDate = '2024-01-02';
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4 }],
      venueProfiles: [{ courtsCount: 2 }],
      startDate,
      endDate,
      setState: true,
    });
    const matchUpId = tournamentEngine.allTournamentMatchUps().matchUps[0].matchUpId;
    let result: any = tournamentEngine.addMatchUpScheduleItems({
      schedule: { scheduledDate: endDate },
      matchUpId,
      drawId: tournamentEngine.allTournamentMatchUps().matchUps[0].drawId,
    });
    expect(result.success).toEqual(true);
    result = tournamentEngine.bulkRescheduleMatchUps({ matchUpIds: [matchUpId], scheduleChange: { daysChange: 1 } });
    expect(result.success).toEqual(true);
    expect(result.allRescheduled).toEqual(false);
    expect(result.notRescheduled.map(({ matchUpId }) => matchUpId)).toEqual([matchUpId]);
    const stored = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { matchUpIds: [matchUpId] } }).matchUps[0];
    expect(stored.schedule.scheduledDate).toEqual(endDate);
  });
});

describe('addCollectionGroup', () => {
  const setup = () => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 2, eventType: TEAM_EVENT, tieFormat: resolveTieFormat(USTA_BREWER_CUP) }],
      setState: true,
    });
    const { event } = tournamentEngine.getEvent({ drawId });
    const collectionIds = event.tieFormat.collectionDefinitions
      .filter(({ collectionGroupNumber }) => !collectionGroupNumber)
      .map(({ collectionId }) => collectionId)
      .slice(0, 2);
    return { drawId, collectionIds };
  };

  it('refuses a negative groupValue', () => {
    const { drawId, collectionIds } = setup();
    const before = recordsState();
    const result: any = tournamentEngine.addCollectionGroup({
      groupDefinition: { groupName: 'G', groupValue: -1 },
      collectionIds,
      drawId,
    });
    expect(result.error).toEqual(INVALID_TIE_FORMAT);
    expect(recordsState()).toEqual(before);
  });

  it('does not write groupNumber onto the caller groupDefinition', () => {
    const { drawId, collectionIds } = setup();
    const groupDefinition: any = { groupName: 'G', groupValue: 1 };
    const result: any = tournamentEngine.addCollectionGroup({ groupDefinition, collectionIds, drawId });
    expect(result.success).toEqual(true);
    expect(groupDefinition.groupNumber).toBeUndefined();
  });
});

describe('addOnlineResource notifies only on change', () => {
  const link = { identifier: 'https://a.example', resourceType: 'URL', resourceSubType: 'WEBSITE', name: 'n' };
  const subscribe = (topic: string) => {
    const notices: any[] = [];
    globalState.setSubscriptions({ subscriptions: { [topic]: (payload: any) => notices.push(...payload) } });
    return notices;
  };

  it('re-adding an identical tournament resource sends no notice', () => {
    mocksEngine.generateTournamentRecord({ setState: true });
    const notices = subscribe(MODIFY_TOURNAMENT_DETAIL);
    let result: any = tournamentEngine.addOnlineResource({ onlineResource: link });
    expect(result.success).toEqual(true);
    expect(notices.length).toEqual(1);
    result = tournamentEngine.addOnlineResource({ onlineResource: link });
    expect(result.success).toEqual(true);
    expect(notices.length).toEqual(1);
    globalState.setSubscriptions({ subscriptions: { [MODIFY_TOURNAMENT_DETAIL]: () => undefined } });
  });

  it('re-adding an identical matchUp resource sends no notice', () => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }], setState: true });
    const matchUpId = tournamentEngine.allTournamentMatchUps().matchUps[0].matchUpId;
    const notices = subscribe(MODIFY_MATCHUP);
    let result: any = tournamentEngine.addOnlineResource({ onlineResource: link, matchUpId, drawId });
    expect(result.success).toEqual(true);
    expect(notices.length).toEqual(1);
    result = tournamentEngine.addOnlineResource({ onlineResource: link, matchUpId, drawId });
    expect(result.success).toEqual(true);
    expect(notices.length).toEqual(1);
    globalState.setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: () => undefined } });
  });
});

describe('updateTieMatchUpScore checks the dual tally before writing', () => {
  it('refuses a round robin dual whose stored group holds no positionAssignments, writing nothing', () => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4, eventType: TEAM_EVENT, drawType: 'ROUND_ROBIN', tieFormat: twoCollections }],
      setState: true,
    });
    editRecord((tournamentRecord) => {
      for (const group of tournamentRecord.events[0].drawDefinitions[0].structures[0].structures)
        delete group.positionAssignments;
    });
    const dual = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { matchUpTypes: ['TEAM'] } }).matchUps[0];
    const before = recordsState();
    const result: any = tournamentEngine.updateTieMatchUpScore({ drawId, matchUpId: dual.matchUpId });
    expect(result.error).toEqual(INVALID_VALUES);
    expect(recordsState()).toEqual(before);
  });
});

describe('modifyTieFormat checks every collection before changing any', () => {
  const setup = () => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 2, eventType: TEAM_EVENT, tieFormat: twoCollections, gender: 'MALE' }],
      setState: true,
    });
    return drawId;
  };

  it('refuses a later collection changed to a gender the event does not admit', () => {
    const drawId = setup();
    const before = recordsState();
    const result: any = tournamentEngine.modifyTieFormat({
      modifiedTieFormat: {
        ...twoCollections,
        collectionDefinitions: [
          { ...twoCollections.collectionDefinitions[0], collectionName: 'Renamed' },
          { ...twoCollections.collectionDefinitions[1], gender: 'FEMALE' },
        ],
      },
      drawId,
    });
    expect(result.error).toEqual(INVALID_GENDER);
    expect(recordsState()).toEqual(before);
  });

  it('refuses an added collection with a gender the event does not admit', () => {
    const drawId = setup();
    const before = recordsState();
    const result: any = tournamentEngine.modifyTieFormat({
      modifiedTieFormat: {
        winCriteria: { valueGoal: 3 },
        collectionDefinitions: [
          { ...twoCollections.collectionDefinitions[0], collectionName: 'Renamed' },
          twoCollections.collectionDefinitions[1],
          {
            collectionId: 'c3',
            collectionName: 'X',
            matchUpType: 'SINGLES',
            matchUpCount: 1,
            matchUpValue: 1,
            gender: 'FEMALE',
          },
        ],
      },
      drawId,
    });
    expect(result.error).toEqual(INVALID_GENDER);
    expect(recordsState()).toEqual(before);
  });
});

describe('setMatchUpStatus refuses a positioned matchUp without a roundNumber before writing', () => {
  it.each(['SINGLE_ELIMINATION', 'FIRST_MATCH_LOSER_CONSOLATION'])(
    '%s: second round stored without one',
    (drawType) => {
      const {
        drawIds: [drawId],
      } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawType, drawSize: 8 }], setState: true });
      editRecord((tournamentRecord) => {
        for (const matchUp of tournamentRecord.events[0].drawDefinitions[0].structures[0].matchUps)
          if (matchUp.roundNumber === 2) delete matchUp.roundNumber;
      });
      const first = tournamentEngine.allTournamentMatchUps().matchUps.find(({ roundNumber }) => roundNumber === 1);
      const before = recordsState();
      const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
      const result: any = tournamentEngine.setMatchUpStatus({ drawId, matchUpId: first.matchUpId, outcome });
      expect(result.error).toEqual(MISSING_ROUND_NUMBER);
      expect(recordsState()).toEqual(before);
    },
  );
});

describe('collection additions leave the caller objects unchanged', () => {
  const setup = () => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 2, eventType: TEAM_EVENT, tieFormat: twoCollections }],
      setState: true,
    });
    return drawId;
  };

  it('addCollectionDefinition neither mints an id on nor reorders the caller collectionDefinition', () => {
    const drawId = setup();
    const collectionDefinition: any = { collectionName: 'X', matchUpType: 'SINGLES', matchUpCount: 1, matchUpValue: 1 };
    const snapshot = structuredClone(collectionDefinition);
    const result: any = tournamentEngine.addCollectionDefinition({ collectionDefinition, drawId });
    expect(result.success).toEqual(true);
    expect(collectionDefinition).toEqual(snapshot);
    const { tieFormat } = tournamentEngine.getTieFormat({ drawId });
    const added = tieFormat.collectionDefinitions.find(({ collectionName }) => collectionName === 'X');
    expect(added.collectionId).toBeDefined();
    expect(added.collectionOrder).toEqual(3);
  });

  it('modifyTieFormat leaves the caller modifiedTieFormat unchanged', () => {
    const drawId = setup();
    const modifiedTieFormat: any = {
      winCriteria: { valueGoal: 3 },
      collectionDefinitions: [
        ...twoCollections.collectionDefinitions,
        { collectionId: 'c3', collectionName: 'X', matchUpType: 'SINGLES', matchUpCount: 1, matchUpValue: 1 },
      ],
    };
    const snapshot = structuredClone(modifiedTieFormat);
    const result: any = tournamentEngine.modifyTieFormat({ modifiedTieFormat, drawId });
    expect(result.success).toEqual(true);
    expect(modifiedTieFormat).toEqual(snapshot);
  });
});
