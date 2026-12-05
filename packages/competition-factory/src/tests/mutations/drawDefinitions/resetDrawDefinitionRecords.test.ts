import { setSubscriptions } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, expect, it } from 'vitest';

// constants
import { ROUND_OUTCOME, ROUND_ROBIN, VOLUNTARY_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { DIRECT_ACCEPTANCE } from '@Constants/entryStatusConstants';
import { DELETED_MATCHUP_IDS } from '@Constants/topicConstants';
import { COMPLETED } from '@Constants/matchUpStatusConstants';

afterEach(() => setSubscriptions({ subscriptions: {} }));

it('resets a draw whose record has no extensions array', () => {
  const {
    drawIds: [drawId],
    tournamentRecord,
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8 }],
    completeAllMatchUps: true,
  });

  // extensions are optional in TODS, so an imported record can omit them
  const drawDefinition = tournamentRecord.events?.[0].drawDefinitions?.[0];
  delete drawDefinition?.extensions;
  tournamentEngine.setState(tournamentRecord);

  const result = tournamentEngine.resetDrawDefinition({ drawId });
  expect(result.success).toEqual(true);

  const { matchUps } = tournamentEngine.allDrawMatchUps({ drawId });
  expect(matchUps.filter(({ winningSide }) => winningSide).length).toEqual(0);
  expect(tournamentEngine.getEvent({ drawId }).drawDefinition.extensions).toEqual([]);
});

it('returns a round robin voluntary consolation to the empty structure the draw was generated with', () => {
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
  const participantIds = eligibleParticipants.map(({ participantId }) => participantId).slice(0, 8);

  let result: any = tournamentEngine.addDrawEntries({
    entryStage: VOLUNTARY_CONSOLATION,
    entryStatus: DIRECT_ACCEPTANCE,
    participantIds,
    drawId,
  });
  expect(result.success).toEqual(true);

  result = tournamentEngine.generateVoluntaryConsolation({ drawType: ROUND_ROBIN, automated: true, drawId });
  expect(result.success).toEqual(true);
  result = tournamentEngine.attachConsolationStructures({ structures: result.structures, links: result.links, drawId });
  expect(result.success).toEqual(true);

  const getConsolation = () =>
    tournamentEngine
      .getEvent({ drawId })
      .drawDefinition.structures.find(({ stage }) => stage === VOLUNTARY_CONSOLATION);

  const consolation = getConsolation();
  const groupMatchUpIds = consolation.structures.flatMap((group) => group.matchUps.map(({ matchUpId }) => matchUpId));
  expect(groupMatchUpIds.length).toEqual(12);

  const { outcome } = mocksEngine.generateOutcomeFromScoreString({
    matchUpStatus: COMPLETED,
    scoreString: '6-1 6-1',
    winningSide: 1,
  });
  result = tournamentEngine.setMatchUpStatus({ matchUpId: groupMatchUpIds[0], outcome, drawId });
  expect(result.success).toEqual(true);

  const deletedMatchUpIds: string[] = [];
  setSubscriptions({
    subscriptions: {
      [DELETED_MATCHUP_IDS]: (notices) => notices.forEach(({ matchUpIds }) => deletedMatchUpIds.push(...matchUpIds)),
    },
  });

  result = tournamentEngine.resetDrawDefinition({ drawId });
  expect(result.success).toEqual(true);

  // the reset removes every consolation entry, so no group may still seat or score them
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  expect(drawDefinition.entries.filter(({ entryStage }) => entryStage === VOLUNTARY_CONSOLATION)).toEqual([]);

  const reset = getConsolation();
  expect(reset.structureId).toEqual(consolation.structureId);
  expect(reset.structures).toBeUndefined();
  expect(reset.structureType).toBeUndefined();
  expect(reset.finishingPosition).toEqual(ROUND_OUTCOME);
  expect(reset.matchUps).toEqual([]);
  expect(reset.positionAssignments).toEqual([]);
  expect(reset.seedAssignments).toEqual([]);
  expect(deletedMatchUpIds.sort()).toEqual([...groupMatchUpIds].sort());

  const { matchUps } = tournamentEngine.allDrawMatchUps({ drawId, matchUpFilters: { matchUpIds: groupMatchUpIds } });
  expect(matchUps).toEqual([]);

  // the consolation can be entered and generated again
  result = tournamentEngine.addDrawEntries({
    entryStage: VOLUNTARY_CONSOLATION,
    entryStatus: DIRECT_ACCEPTANCE,
    participantIds,
    drawId,
  });
  expect(result.success).toEqual(true);
  result = tournamentEngine.generateVoluntaryConsolation({ drawType: ROUND_ROBIN, automated: true, drawId });
  expect(result.success).toEqual(true);
  result = tournamentEngine.attachConsolationStructures({ structures: result.structures, links: result.links, drawId });
  expect(result.success).toEqual(true);
  expect(getConsolation().structures.flatMap((group) => group.matchUps).length).toEqual(12);
});
