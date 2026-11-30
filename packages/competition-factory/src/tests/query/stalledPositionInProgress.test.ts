import { STALLED_POSITION } from '@Query/drawDefinition/getStructureInconsistencies';
import { IN_PROGRESS, WALKOVER } from '@Constants/matchUpStatusConstants';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

it('keeps a semifinal open for the winner of an in-progress quarterfinal after a walkover', () => {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8 }],
    setState: true,
  });
  const matches = () => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
  const quarters = matches()
    .filter((match) => match.roundNumber === 1)
    .sort((a, b) => a.roundPosition - b.roundPosition);
  expect(quarters).toHaveLength(4);
  for (const { matchUpId } of quarters) {
    expect(
      tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome: { matchUpStatus: IN_PROGRESS } }).success,
    ).toBe(true);
  }
  expect(
    tournamentEngine.setMatchUpStatus({
      drawId,
      matchUpId: quarters[2].matchUpId,
      outcome: { matchUpStatus: WALKOVER, winningSide: 2 },
    }).success,
  ).toBe(true);

  const semifinalists = () =>
    matches()
      .find((match) => match.roundNumber === 2 && match.roundPosition === 2)
      ?.sides?.map((side) => side.participantId)
      .filter(Boolean);
  const advanced = quarters[2].sides[1].participantId;
  expect(semifinalists()).toEqual([advanced]);
  const { inconsistencies } = tournamentEngine.getDrawInconsistencies({ drawId });
  expect(inconsistencies.filter((issue) => issue.issueType === STALLED_POSITION)).toEqual([]);

  expect(
    tournamentEngine.setMatchUpStatus({
      drawId,
      matchUpId: quarters[3].matchUpId,
      outcome: { winningSide: 1 },
    }).success,
  ).toBe(true);
  expect(semifinalists()).toEqual(expect.arrayContaining([advanced, quarters[3].sides[0].participantId]));
});
