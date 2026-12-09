import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { DIRECT_ACCEPTANCE, UNGROUPED } from '@Constants/entryStatusConstants';
import { INSUFFICIENT_UUIDS } from '@Constants/errorConditionConstants';
import { INDIVIDUAL, PAIR, TEAM } from '@Constants/participantConstants';
import { DOUBLES_EVENT } from '@Constants/eventConstants';

/**
 * A caller-supplied `uuids` pool is strict (docs: concepts/caller-supplied-identity): absent → mint; supplied with
 * entries → draw; supplied and exhausted → INSUFFICIENT_UUIDS, refused before anything is written. Before, these
 * mutations silently minted once the pool ran dry, so a replay diverged from its origin without a signal.
 */

const snapshot = () => JSON.stringify(tournamentEngine.getTournament().tournamentRecord);
const individualIds = () =>
  tournamentEngine
    .getParticipants({ participantFilters: { participantTypes: [INDIVIDUAL] } })
    .participants.map((participant: any) => participant.participantId);
const participantsOfType = (participantType: string) =>
  tournamentEngine.getParticipants({ participantFilters: { participantTypes: [participantType] } }).participants;

describe('addEventEntryPairs', () => {
  const setup = () => {
    const result: any = mocksEngine.generateTournamentRecord({
      eventProfiles: [{ eventType: DOUBLES_EVENT }],
      participantsProfile: { participantsCount: 8 },
      setState: true,
    });
    const [a, b, c, d] = individualIds();
    return {
      eventId: result.eventIds[0],
      participantIdPairs: [
        [a, b],
        [c, d],
      ],
    };
  };

  it('refuses a pool shorter than the pairs it must create, writing nothing', () => {
    const { eventId, participantIdPairs } = setup();
    const before = snapshot();
    const uuids = ['only-one'];
    const result: any = tournamentEngine.addEventEntryPairs({ eventId, participantIdPairs, uuids });
    expect(result.error).toEqual(INSUFFICIENT_UUIDS);
    expect(snapshot()).toEqual(before);
    expect(participantsOfType(PAIR)).toEqual([]);
    expect(uuids).toEqual(['only-one']);
  });

  it('refuses an empty supplied pool', () => {
    const { eventId, participantIdPairs } = setup();
    const result: any = tournamentEngine.addEventEntryPairs({ eventId, participantIdPairs, uuids: [] });
    expect(result.error).toEqual(INSUFFICIENT_UUIDS);
    expect(participantsOfType(PAIR)).toEqual([]);
  });

  it('draws every pair id from a full pool', () => {
    const { eventId, participantIdPairs } = setup();
    const result: any = tournamentEngine.addEventEntryPairs({ eventId, participantIdPairs, uuids: ['p-2', 'p-1'] });
    expect(result.success).toEqual(true);
    expect(result.newParticipantIds).toEqual(['p-1', 'p-2']);
  });

  it('mints when no pool is supplied', () => {
    const { eventId, participantIdPairs } = setup();
    const result: any = tournamentEngine.addEventEntryPairs({ eventId, participantIdPairs });
    expect(result.success).toEqual(true);
    expect(result.newParticipantIds.length).toEqual(2);
  });
});

describe('createTeamsFromParticipantAttributes', () => {
  const setup = () => {
    mocksEngine.generateTournamentRecord({ participantsProfile: { participantsCount: 32 }, setState: true });
    const values = new Set(
      participantsOfType(INDIVIDUAL).map((participant: any) => participant.person?.nationalityCode),
    );
    values.delete(undefined);
    expect(values.size).toBeGreaterThan(1);
    return values.size;
  };

  it('refuses a pool shorter than the teams it must create, writing nothing', () => {
    const teamsCount = setup();
    const before = snapshot();
    const uuids = Array.from({ length: teamsCount - 1 }, (_, i) => `team-${i}`);
    const result: any = tournamentEngine.createTeamsFromParticipantAttributes({
      personAttribute: 'nationalityCode',
      uuids,
    });
    expect(result.error).toEqual(INSUFFICIENT_UUIDS);
    expect(snapshot()).toEqual(before);
    expect(participantsOfType(TEAM)).toEqual([]);
    expect(uuids.length).toEqual(teamsCount - 1);
  });

  it('draws every team id from a full pool', () => {
    const teamsCount = setup();
    const uuids = Array.from({ length: teamsCount }, (_, i) => `team-${i}`);
    const result: any = tournamentEngine.createTeamsFromParticipantAttributes({
      personAttribute: 'nationalityCode',
      uuids,
    });
    expect(result.success).toEqual(true);
    const teamIds = participantsOfType(TEAM).map((team: any) => team.participantId);
    expect(teamIds.sort()).toEqual([...uuids].sort());
  });

  it('mints when no pool is supplied', () => {
    const teamsCount = setup();
    const result: any = tournamentEngine.createTeamsFromParticipantAttributes({ personAttribute: 'nationalityCode' });
    expect(result.success).toEqual(true);
    expect(participantsOfType(TEAM).length).toEqual(teamsCount);
  });
});

describe('modifyPairAssignment', () => {
  const setup = () => {
    const {
      tournamentRecord,
      drawIds: [drawId],
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({
      participantsProfile: { participantsCount: 10, participantType: PAIR },
      drawProfiles: [{ drawSize: 8, eventType: DOUBLES_EVENT }],
    });
    tournamentEngine.setState(tournamentRecord);

    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const enteredIds = drawDefinition.entries.map(({ participantId }: any) => participantId);
    const pairs = participantsOfType(PAIR);
    const enteredIndividualIds = pairs
      .filter(({ participantId }: any) => enteredIds.includes(participantId))
      .flatMap(({ individualParticipantIds }: any) => individualParticipantIds);
    const ungrouped = individualIds().filter((id: string) => !enteredIndividualIds.includes(id));
    const added: any = tournamentEngine.addEventEntries({ participantIds: ungrouped, entryStatus: UNGROUPED, eventId });
    expect(added.success).toEqual(true);

    const { event } = tournamentEngine.getEvent({ drawId });
    const participantId = event.entries.find(({ entryStatus }: any) => entryStatus === DIRECT_ACCEPTANCE).participantId;
    const pair = pairs.find((p: any) => p.participantId === participantId);
    return {
      existingIndividualParticipantId: pair.individualParticipantIds[0],
      replacementIndividualParticipantId: ungrouped[0],
      participantId,
      eventId,
      drawId,
    };
  };

  it('refuses an exhausted pool before the new pair is added, writing nothing', () => {
    const params = setup();
    const before = snapshot();
    const pairsCount = participantsOfType(PAIR).length;
    const result: any = tournamentEngine.modifyPairAssignment({ ...params, uuids: [] });
    expect(result.error).toEqual(INSUFFICIENT_UUIDS);
    expect(snapshot()).toEqual(before);
    expect(participantsOfType(PAIR).length).toEqual(pairsCount);
  });

  it('draws the new pair id from a supplied pool', () => {
    const params = setup();
    const result: any = tournamentEngine.modifyPairAssignment({ ...params, uuids: ['new-pair'] });
    expect(result.success).toEqual(true);
    expect(result.newPairParticipantId).toEqual('new-pair');
  });

  it('mints when no pool is supplied', () => {
    const params = setup();
    const result: any = tournamentEngine.modifyPairAssignment(params);
    expect(result.success).toEqual(true);
    expect(typeof result.newPairParticipantId).toEqual('string');
  });
});
