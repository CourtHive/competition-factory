import { getTournamentRecords } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { DIRECT_ACCEPTANCE } from '@Constants/entryStatusConstants';
import {
  DRAW_DEFINITION_NOT_FOUND,
  INVALID_ENTRY_STATUS,
  INVALID_STAGE,
  PARTICIPANT_NOT_FOUND,
} from '@Constants/errorConditionConstants';

// a copy that later in-place edits cannot reach
const recordsState = () => structuredClone(getTournamentRecords());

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
