import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it, describe } from 'vitest';

// constants
import { DEFAULTED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { LUCKY_DRAW } from '@Constants/drawDefinitionConstants';

// drawSize 26 → 13 first-round matchUps: an odd count, so round 1 is a pre-feed round needing one lucky loser
function completeFirstRoundWithOneExit(exitStatus: string) {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: LUCKY_DRAW, drawSize: 26 }],
    setState: true,
  });

  const firstRound = tournamentEngine
    .allTournamentMatchUps({ matchUpFilters: { roundNumbers: [1] } })
    .matchUps.sort((a, b) => a.roundPosition - b.roundPosition);
  expect(firstRound.length).toEqual(13);

  firstRound.forEach((matchUp, index) => {
    const outcome = index
      ? mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 }).outcome
      : { matchUpStatus: exitStatus, winningSide: 1 };
    const result = tournamentEngine.setMatchUpStatus({ drawId, matchUpId: matchUp.matchUpId, outcome });
    expect(result.success).toEqual(true);
  });

  const exitMatchUp = tournamentEngine.findMatchUp({ drawId, matchUpId: firstRound[0].matchUpId }).matchUp;
  expect(exitMatchUp.matchUpStatus).toEqual(exitStatus);
  const exitLoserId = exitMatchUp.sides.find((side) => side.sideNumber === 2).participantId;
  expect(exitLoserId).toBeDefined();

  return { drawId, exitLoserId };
}

describe('lucky draw: losers by walkover or default are not eligible lucky losers', () => {
  it.each([WALKOVER, DEFAULTED])(
    '%s loser is excluded from eligibleLosers and refused by advancement',
    (exitStatus) => {
      const { drawId, exitLoserId } = completeFirstRoundWithOneExit(exitStatus);

      const round = tournamentEngine.getLuckyDrawRoundStatus({ drawId }).rounds[0];
      expect(round.needsLuckySelection).toEqual(true);
      expect(round.requiredLuckyLoserCount).toEqual(1);

      const eligibleIds = round.eligibleLosers.map((loser) => loser.participantId);
      expect(eligibleIds).not.toContain(exitLoserId);
      expect(round.excludedLosers.map((loser) => loser.participantId)).toEqual([exitLoserId]);
      expect(round.eligibleLosers.length).toEqual(12);
      for (const loser of round.eligibleLosers) expect(Number.isFinite(loser.margin)).toEqual(true);

      const drawBefore = JSON.stringify(tournamentEngine.getEvent({ drawId }).drawDefinition);
      const refused = tournamentEngine.luckyDrawAdvancement({ drawId, roundNumber: 1, participantId: exitLoserId });
      expect(refused.error).toEqual(INVALID_VALUES);
      // refused before any write
      expect(JSON.stringify(tournamentEngine.getEvent({ drawId }).drawDefinition)).toEqual(drawBefore);

      const advanced = tournamentEngine.luckyDrawAdvancement({ drawId, roundNumber: 1, participantId: eligibleIds[0] });
      expect(advanced.success).toEqual(true);
    },
  );
});
