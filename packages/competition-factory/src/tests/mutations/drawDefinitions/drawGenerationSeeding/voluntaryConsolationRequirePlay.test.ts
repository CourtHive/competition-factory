import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';

function setup() {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        drawSize: 8,
        outcomes: [
          { roundNumber: 1, roundPosition: 1, matchUpStatus: WALKOVER, winningSide: 1 },
          { roundNumber: 1, roundPosition: 2, scoreString: '6-1 6-1', winningSide: 1 },
          { roundNumber: 1, roundPosition: 3, matchUpStatus: DOUBLE_WALKOVER },
        ],
      },
    ],
    setState: true,
  });
  const { matchUps } = tournamentEngine.allDrawMatchUps({
    drawId,
    inContext: true,
    matchUpFilters: { roundNumbers: [1] },
  });
  const loserOf = (roundPosition: number) => {
    const matchUp = matchUps.find((m) => m.roundPosition === roundPosition);
    return matchUp.sides.find((side) => side.sideNumber === 3 - matchUp.winningSide).participantId;
  };
  return { drawId, walkoverLoserId: loserOf(1), playedLoserId: loserOf(2) };
}

it('does not count a walkover as play under requirePlay', () => {
  const { drawId, walkoverLoserId, playedLoserId } = setup();

  const eligibleIds = (params) =>
    tournamentEngine
      .getEligibleVoluntaryConsolationParticipants({ drawId, ...params })
      .eligibleParticipants.map(({ participantId }) => participantId);

  // requirePlay defaults to true
  expect(eligibleIds({})).toEqual([playedLoserId]);
  expect(eligibleIds({ requirePlay: true })).toEqual([playedLoserId]);
  expect(eligibleIds({ requirePlay: true, excludedMatchUpStatuses: [WALKOVER] })).toEqual([playedLoserId]);

  const withoutPlay = eligibleIds({ requirePlay: false });
  expect(withoutPlay).toContain(walkoverLoserId);
  expect(withoutPlay).toContain(playedLoserId);
});
