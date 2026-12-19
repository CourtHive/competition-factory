import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { SINGLES_MATCHUP, TEAM_MATCHUP } from '@Constants/matchUpTypes';
import { COMPLETED } from '@Constants/matchUpStatusConstants';
import { TEAM_EVENT } from '@Constants/eventConstants';

/**
 * A TEAM tie decided by aggregate points, whose `winCriteria.tallyDirectives` break a level total. Two singles lines,
 * each one timed set: one side takes the first 11-10, the other takes the second 11-10. The tie is level at 21-21 and
 * the two sides hold mirror-image results: a line each, the same points won and lost. Nothing in the results favours
 * either side.
 *
 * A tournament director would expect a tie that level to stay undecided, with no winner and nobody sent on, until a
 * decision made outside the score is recorded for it (`score.overtime`: `decidedIn: 'EXTERNAL'`, `decidedBy`).
 *
 * Today the tally of the one tie leaves the two sides tied for first place, and the side listed first in that tied
 * order is taken as the winner. That is the side which won the first line, so the tie is COMPLETED with a winner who
 * advances, and swapping the two line results swaps the winner.
 */
const tieFormat: any = {
  winCriteria: { aggregateValue: true, tallyDirectives: [{ attribute: 'matchUpsPct', idsFilter: false }] },
  collectionDefinitions: [
    {
      collectionId: 'singles',
      collectionName: 'Singles',
      matchUpType: SINGLES_MATCHUP,
      matchUpFormat: 'SET1A-S:T10',
      matchUpCount: 2,
      scoreValue: 1,
    },
  ],
};

// the side that takes the first line 11-10; the other side takes the second line 11-10
function mirroredTie(firstLineWinner: number) {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 4, drawType: SINGLE_ELIMINATION, eventType: TEAM_EVENT, tieFormat }],
    setState: true,
  });
  expect(generateAndAttachLineUps(tournamentEngine, { drawId, useDefaultEventRanking: true }).success).toEqual(true);
  const { matchUps } = tournamentEngine.allTournamentMatchUps({ inContext: true });
  const tie = matchUps.find(
    (matchUp: any) =>
      matchUp.matchUpType === TEAM_MATCHUP &&
      matchUp.roundNumber === 1 &&
      matchUp.sides.every((side: any) => side.participantId),
  );
  const lines = matchUps
    .filter(({ matchUpTieId }: any) => matchUpTieId === tie.matchUpId)
    .sort((a: any, b: any) => a.collectionPosition - b.collectionPosition);
  expect(lines.length).toEqual(2);
  lines.forEach((line: any, index: number) => {
    const winningSide = index === 0 ? firstLineWinner : 3 - firstLineWinner;
    const sets = [{ setNumber: 1, side1Score: winningSide === 1 ? 11 : 10, side2Score: winningSide === 2 ? 11 : 10 }];
    const result = tournamentEngine.setMatchUpStatus({
      outcome: { matchUpStatus: COMPLETED, score: { sets }, winningSide },
      matchUpId: line.matchUpId,
      drawId,
    });
    expect(result.success).toEqual(true);
  });
  const after = tournamentEngine.findMatchUp({ drawId, matchUpId: tie.matchUpId, inContext: true }).matchUp;
  const final = tournamentEngine
    .allTournamentMatchUps({ inContext: true })
    .matchUps.find((matchUp: any) => matchUp.matchUpType === TEAM_MATCHUP && matchUp.roundNumber === 2);
  return { after, advanced: final.sides.filter((side: any) => side.participantId).length };
}

describe('a level TEAM tie its tally cannot separate', () => {
  it.each([1, 2])('is level on every result when side %s takes the first line', (firstLineWinner) => {
    const { after } = mirroredTie(firstLineWinner);
    expect(after.score.sets[0]).toMatchObject({ side1Score: 21, side2Score: 21 });
    expect(after.tieMatchUps.map(({ winningSide }: any) => winningSide).sort()).toEqual([1, 2]);
  });

  // observed: winningSide 1 when side 1 takes the first line, winningSide 2 when side 2 does; COMPLETED, one advanced
  it.fails.each([1, 2])('names no winner when side %s takes the first line', (firstLineWinner) => {
    const { after } = mirroredTie(firstLineWinner);
    expect(after.winningSide).toBeUndefined();
  });

  it.fails.each([1, 2])('sends nobody on when side %s takes the first line', (firstLineWinner) => {
    const { advanced } = mirroredTie(firstLineWinner);
    expect(advanced).toEqual(0);
  });

  // the pin: the winner today is whichever side took the first line; remove with the two `fails` above when fixed
  it.each([1, 2])('today gives the tie to side %s, who took the first line', (firstLineWinner) => {
    const { after, advanced } = mirroredTie(firstLineWinner);
    expect(after).toMatchObject({ matchUpStatus: COMPLETED, winningSide: firstLineWinner });
    expect(advanced).toEqual(1);
  });
});
