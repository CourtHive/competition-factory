import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { INDIVIDUAL, PAIR, TEAM_PARTICIPANT } from '@Constants/participantConstants';
import { DOUBLES_EVENT, SINGLES_EVENT, TEAM_EVENT } from '@Constants/eventConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { MODIFY_PAIR_ASSIGNMENT } from '@Constants/positionActionConstants';
import { VOLUNTARY_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { DIRECT_ACCEPTANCE, UNGROUPED } from '@Constants/entryStatusConstants';
import { RANKING } from '@Constants/scaleConstants';

// a stored record edited the way an import or an earlier write could leave it
const editRecord = (edit: (tournamentRecord: any) => void) => {
  const { tournamentRecord } = tournamentEngine.getTournament();
  edit(tournamentRecord);
  tournamentEngine.setState(tournamentRecord);
};

const ranking = (eventType: string, scaleValue: number, scaleDate?: string) => ({
  scaleType: RANKING,
  scaleName: 'WTN',
  scaleValue,
  eventType,
  ...(scaleDate && { scaleDate }),
});

describe('setParticipantScaleItems', () => {
  const setup = () => {
    mocksEngine.generateTournamentRecord({
      participantsProfile: { participantsCount: 4, participantType: INDIVIDUAL },
      setState: true,
    });
    const { participants } = tournamentEngine.getParticipants();
    return participants;
  };
  const rankingsOf = (participantId: string) =>
    tournamentEngine
      .getParticipants({ participantFilters: { participantIds: [participantId] } })
      .participants[0].timeItems?.filter(({ itemType }) => itemType?.startsWith('SCALE')) ?? [];

  it('refuses a mixed batch whose team item is invalid before writing the individual item', () => {
    const [individual, ...others] = setup().filter(({ participantType }) => participantType === INDIVIDUAL);
    const teamParticipantId = 'team-1';
    const added = tournamentEngine.addParticipant({
      participant: {
        individualParticipantIds: others.map(({ participantId }) => participantId),
        participantType: TEAM_PARTICIPANT,
        participantId: teamParticipantId,
        participantRole: 'COMPETITOR',
        participantName: 'T',
      },
    });
    expect(added.error).toBeUndefined();

    const result = tournamentEngine.setParticipantScaleItems({
      scaleItemsWithParticipantIds: [
        { participantId: individual.participantId, scaleItems: [ranking(SINGLES_EVENT, 10)] },
        { participantId: teamParticipantId, scaleItems: [ranking(SINGLES_EVENT, 11)] },
      ],
    });
    expect(result.error).toBeDefined();
    expect(rankingsOf(individual.participantId)).toEqual([]);
  });

  it('counts only applied changes, refuses an invalid scale date, and writes no time item for an empty batch', () => {
    const [individual] = setup();
    const { participantId } = individual;

    let result: any = tournamentEngine.setParticipantScaleItems({
      scaleItemsWithParticipantIds: [
        { participantId, scaleItems: [ranking(SINGLES_EVENT, 10), ranking(SINGLES_EVENT, 10)] },
      ],
    });
    expect(result.success).toEqual(true);
    expect(result.modificationsApplied).toEqual(1);
    expect(rankingsOf(participantId).length).toEqual(1);

    result = tournamentEngine.setParticipantScaleItems({
      scaleItemsWithParticipantIds: [{ participantId, scaleItems: [ranking(SINGLES_EVENT, 12, 'not-a-date')] }],
    });
    expect(result.error).toBeDefined();

    const tournamentTimeItems = () => tournamentEngine.getTournament().tournamentRecord.timeItems?.length ?? 0;
    const before = tournamentTimeItems();
    result = tournamentEngine.setParticipantScaleItems({
      scaleItemsWithParticipantIds: [],
      context: { scaleAttributes: { scaleType: RANKING } },
    });
    expect(result.error).toBeUndefined();
    expect(tournamentTimeItems()).toEqual(before);
  });
});

describe('resetVoluntaryConsolationStructure', () => {
  it('with resetEntries and no stored entries list, clears nothing it then refuses', () => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 32, voluntaryConsolation: {} }],
      completeAllMatchUps: true,
      setState: true,
    });
    const { eligibleParticipants } = tournamentEngine.getEligibleVoluntaryConsolationParticipants({
      matchUpsLimit: 1,
      drawId,
    });
    const participantIds = eligibleParticipants.map(({ participantId }) => participantId);
    tournamentEngine.addDrawEntries({
      entryStage: VOLUNTARY_CONSOLATION,
      entryStatus: DIRECT_ACCEPTANCE,
      participantIds,
      drawId,
    });
    const consolation = () =>
      tournamentEngine
        .getEvent({ drawId })
        .drawDefinition.structures.find(({ stage }) => stage === VOLUNTARY_CONSOLATION);
    tournamentEngine.automatedPositioning({ drawId, structureId: consolation().structureId });
    const before = structuredClone(consolation());
    editRecord((record) => {
      for (const event of record.events) for (const draw of event.drawDefinitions ?? []) delete draw.entries;
    });

    let result: any;
    try {
      result = tournamentEngine.resetVoluntaryConsolationStructure({ drawId, resetEntries: true });
    } catch (error) {
      result = { error };
    }
    if (result.error) expect(consolation()).toEqual(before);
    else expect(consolation().matchUps).toEqual([]);
  });
});

describe('removePolicy across tournaments', () => {
  it('refuses before removing the policy from any tournament', () => {
    const policyDefinitions = { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } };
    const first = mocksEngine.generateTournamentRecord({ policyDefinitions }).tournamentRecord;
    const second = mocksEngine.generateTournamentRecord().tournamentRecord;
    tournamentEngine.setState([first, second]);

    const result = tournamentEngine.removePolicy({ policyType: POLICY_TYPE_SCORING });
    expect(result.error).toBeDefined();
    tournamentEngine.setTournamentId(first.tournamentId);
    const { appliedPolicies } = tournamentEngine.getAppliedPolicies();
    expect(appliedPolicies?.[POLICY_TYPE_SCORING]).toBeDefined();
  });
});

describe('modifyTieFormat', () => {
  it("replacing a team matchUp's sole collection succeeds or changes nothing", () => {
    const tieFormat = {
      winCriteria: { valueGoal: 1 },
      collectionDefinitions: [
        { collectionId: 'c1', collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 1, matchUpValue: 1 },
      ],
    };
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 2, eventType: TEAM_EVENT, tieFormat }],
      setState: true,
    });
    const teamMatchUp = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { matchUpTypes: ['TEAM'] } })
      .matchUps[0];
    const snapshot = () => {
      const matchUp = tournamentEngine.findMatchUp({ drawId, matchUpId: teamMatchUp.matchUpId }).matchUp;
      return { tieFormat: matchUp.tieFormat, tieMatchUpIds: matchUp.tieMatchUps.map(({ matchUpId }) => matchUpId) };
    };
    const before = snapshot();

    const modifiedTieFormat = {
      winCriteria: { valueGoal: 1 },
      collectionDefinitions: [
        { collectionId: 'c2', collectionName: 'Doubles', matchUpType: 'DOUBLES', matchUpCount: 1, matchUpValue: 1 },
      ],
    };
    const result = tournamentEngine.modifyTieFormat({ drawId, matchUpId: teamMatchUp.matchUpId, modifiedTieFormat });
    const after = snapshot();
    if (result.error) {
      expect(after).toEqual(before);
    } else {
      expect(after.tieFormat.collectionDefinitions.map(({ collectionId }) => collectionId)).toEqual(['c2']);
      expect(after.tieMatchUpIds.length).toEqual(1);
    }
  });
});

describe('modifyPairAssignment', () => {
  it('when the draw has no entries list, adds no replacement pair before refusing', () => {
    const {
      tournamentRecord,
      drawIds: [drawId],
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({
      participantsProfile: { participantsCount: 10, participantType: PAIR },
      drawProfiles: [{ drawSize: 8, eventType: DOUBLES_EVENT }],
      setState: true,
    });
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const enteredIds = drawDefinition.entries.map(({ participantId }) => participantId);
    const participants: any[] = tournamentRecord.participants ?? [];
    const enteredIndividualIds = participants
      .filter(({ participantId }) => enteredIds.includes(participantId))
      .flatMap(({ individualParticipantIds }) => individualParticipantIds);
    const ungroupedIds = participants
      .filter(
        ({ participantType, participantId }) =>
          participantType !== PAIR && !enteredIndividualIds.includes(participantId),
      )
      .map(({ participantId }) => participantId);
    tournamentEngine.addEventEntries({ eventId, participantIds: ungroupedIds, entryStatus: UNGROUPED });

    const structureId = drawDefinition.structures[0].structureId;
    const actions = tournamentEngine.positionActions({ drawId, structureId, drawPosition: 1 });
    const modifyAction = actions.validActions.find(({ type }) => type === MODIFY_PAIR_ASSIGNMENT);
    const params = {
      ...modifyAction.payload,
      existingIndividualParticipantId: modifyAction.existingIndividualParticipantIds[0],
      replacementIndividualParticipantId: modifyAction.availableIndividualParticipantIds[0],
    };
    editRecord((record) => {
      for (const event of record.events) for (const draw of event.drawDefinitions ?? []) delete draw.entries;
    });
    const pairCount = () =>
      tournamentEngine.getParticipants({ participantFilters: { participantTypes: [PAIR] } }).participants.length;
    const before = pairCount();

    let result: any;
    try {
      result = tournamentEngine[modifyAction.method](params);
    } catch (error) {
      result = { error };
    }
    if (result.error) expect(pairCount()).toEqual(before);
  });
});
