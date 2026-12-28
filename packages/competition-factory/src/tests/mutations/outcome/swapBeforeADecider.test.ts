import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { CANNOT_CHANGE_WINNING_SIDE } from '@Constants/errorConditionConstants';
import { COMPLETED, INCOMPLETE, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';

const drawId = 'draw';
const matchUps = (): any[] => tournamentEngine.allDrawMatchUps({ inContext: true, drawId }).matchUps ?? [];
const named = (structureName: string) => matchUps().filter((matchUp) => matchUp.structureName === structureName);
const decider = () => named('Decider')[0];
const final = () => named('Main').find((matchUp) => matchUp.winnerMatchUpId === decider().matchUpId);
const enter = (matchUpId: string, outcome: any, params = {}) =>
  tournamentEngine.setMatchUpStatus({ matchUpId, outcome, drawId, ...params });
const scored = (winningSide: number) =>
  mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-3 6-3', winningSide }).outcome;

/** Everything is played up to the final, which the player from the backdraw wins. */
function playedToTheDecider() {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: DOUBLE_ELIMINATION, drawSize: 8, drawId }],
    nonRandom: 1,
    setState: true,
  });
  let ready = matchUps().find((matchUp) => matchUp.readyToScore && !matchUp.winningSide);
  while (ready && ready.matchUpId !== decider().matchUpId) {
    expect(enter(ready.matchUpId, scored(ready.matchUpId === final().matchUpId ? comeback() : 1)).success).toEqual(
      true,
    );
    ready = matchUps().find((matchUp) => matchUp.readyToScore && !matchUp.winningSide);
  }
}
// the side of the final whose player has lost before
const comeback = () => {
  const lost = new Set(
    named('Main').flatMap((matchUp) =>
      matchUp.winningSide ? [matchUp.sides[2 - matchUp.winningSide].participantId] : [],
    ),
  );
  return final().sides.find((side: any) => lost.has(side.participantId)).sideNumber;
};

describe('the final before a decider is exchanged', () => {
  it.each([
    ['scored', () => scored(1)],
    ['a walkover', () => ({ matchUpStatus: WALKOVER, winningSide: 1 })],
    ['incomplete', () => ({ matchUpStatus: INCOMPLETE })],
  ])('is refused while the decider is %s, and accepted once that is cleared', (_label, outcome) => {
    playedToTheDecider();
    expect(enter(decider().matchUpId, outcome()).success).toEqual(true);
    const before = decider();
    const { matchUpId, winningSide } = final();
    const flip = () => enter(matchUpId, scored(3 - winningSide), { allowChangePropagation: true });

    const refused = flip();
    expect(refused.error).toMatchObject({ code: CANNOT_CHANGE_WINNING_SIDE.code });
    expect(final().winningSide).toEqual(winningSide);
    expect(decider()).toEqual(before);

    expect(enter(decider().matchUpId, { matchUpStatus: TO_BE_PLAYED }).success).toEqual(true);
    expect(flip().success).toEqual(true);
    expect(final()).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 3 - winningSide });
    expect(decider().winningSide).toBeUndefined();
  });
});
