import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { STRUCTURE_NOT_FOUND } from '@Constants/errorConditionConstants';

// an 8 draw with two first round matchUps completed: 7 matchUps, 2 with a winningSide, 5 with both participants
const setup = () => {
  const {
    drawIds: [drawId],
    tournamentRecord,
  } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8, completionGoal: 2 }] });
  tournamentEngine.setState(tournamentRecord);
  return drawId;
};

it('getAllStructureMatchUps resolves the structure from drawId and structureId', () => {
  const drawId = setup();
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const { structureId } = drawDefinition.structures[0];

  let result = tournamentEngine.getAllStructureMatchUps({ drawId, structureId });
  expect(result.error).toBeUndefined();
  expect(result.matchUps.length).toEqual(7);

  result = tournamentEngine.getAllStructureMatchUps({ drawId, structureId, inContext: true });
  expect(result.matchUps.length).toEqual(7);
  expect(result.matchUps.every((matchUp) => matchUp.structureId === structureId)).toBe(true);

  result = tournamentEngine.getAllStructureMatchUps({ drawId, structureId: 'bogus' });
  expect(result.error).toEqual(STRUCTURE_NOT_FOUND);
});

it('hasWinningSide keeps matchUps with a winner when true and those without when false', () => {
  setup();
  const winners = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { hasWinningSide: true } }).matchUps;
  expect(winners.length).toEqual(2);
  expect(winners.every(({ winningSide }) => [1, 2].includes(winningSide))).toBe(true);

  const undecided = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { hasWinningSide: false } }).matchUps;
  expect(undecided.length).toEqual(5);
  expect(undecided.every(({ winningSide }) => !winningSide)).toBe(true);

  const stored = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { hasWinningSide: true }, inContext: false });
  expect(stored.matchUps.length).toEqual(2);
});

it('hasParticipantsCount is applied as a matchUpFilter', () => {
  const drawId = setup();
  const contextFiltered = tournamentEngine.allTournamentMatchUps({ contextFilters: { hasParticipantsCount: 2 } });
  expect(contextFiltered.matchUps.length).toEqual(5);

  const filtered = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { hasParticipantsCount: 2 } });
  expect(filtered.matchUps.length).toEqual(5);

  // at least N participants
  const all = tournamentEngine.allTournamentMatchUps().matchUps;
  const participantsCount = (matchUp) => matchUp.sides.filter(({ participantId }) => participantId).length;
  for (const hasParticipantsCount of [1, 2]) {
    const expected = all.filter((matchUp) => participantsCount(matchUp) >= hasParticipantsCount).length;
    const { matchUps } = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { hasParticipantsCount } });
    expect(matchUps.length).toEqual(expected);
  }

  // stored matchUps carry no sides: they are hydrated to be counted, as for readyToScore
  const stored = tournamentEngine.allDrawMatchUps({
    matchUpFilters: { hasParticipantsCount: 2 },
    inContext: false,
    drawId,
  });
  expect(stored.matchUps.length).toEqual(5);

  const drawFiltered = tournamentEngine.allDrawMatchUps({ drawId, matchUpFilters: { hasParticipantsCount: 2 } });
  expect(drawFiltered.matchUps.length).toEqual(5);
});
