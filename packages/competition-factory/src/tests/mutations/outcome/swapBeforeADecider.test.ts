import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { CANNOT_CHANGE_WINNING_SIDE } from '@Constants/errorConditionConstants';
import { COMPLETED, DEAD_RUBBER, INCOMPLETE, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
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
    ['scored', () => scored(1), /6-3 6-3, won by \w+/],
    ['scored for the other side', () => scored(2), /6-3 6-3, won by \w+/],
    ['a walkover', () => ({ matchUpStatus: WALKOVER, winningSide: 1 }), /WALKOVER, won by \w+/],
    ['incomplete', () => ({ matchUpStatus: INCOMPLETE }), /INCOMPLETE\./],
  ])('is refused while the decider is %s, and accepted once that is cleared', (_label, outcome, message) => {
    playedToTheDecider();
    expect(enter(decider().matchUpId, outcome()).success).toEqual(true);
    const before = decider();
    const { matchUpId, winningSide } = final();
    const flip = () => enter(matchUpId, scored(3 - winningSide), { allowChangePropagation: true });

    const refused = flip();
    expect(refused.error).toMatchObject({ code: CANNOT_CHANGE_WINNING_SIDE.code });
    expect(refused.context.blockingMatchUpId).toEqual(before.matchUpId);
    expect(refused.info).toMatch(message);
    expect(final().winningSide).toEqual(winningSide);
    expect(decider()).toEqual(before);

    expect(enter(decider().matchUpId, { matchUpStatus: TO_BE_PLAYED }).success).toEqual(true);
    expect(flip().success).toEqual(true);
    expect(final()).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 3 - winningSide });
    expect(decider().winningSide).toBeUndefined();
  });

  it('keeps a note on the decider through the clear and the correction', () => {
    playedToTheDecider();
    const { matchUpId } = decider();
    const notes = 'Played: 6-3 6-3';
    expect(enter(matchUpId, scored(1), { notes }).success).toEqual(true);
    expect(enter(matchUpId, { matchUpStatus: TO_BE_PLAYED }).success).toEqual(true);
    const flipped = enter(final().matchUpId, scored(3 - final().winningSide), { allowChangePropagation: true });
    expect(flipped.success).toEqual(true);
    expect(decider()).toMatchObject({ matchUpStatus: DEAD_RUBBER, notes });
  });

  it('is refused too where a decider was played that was not due, and now would be', () => {
    playedToTheDecider();
    const { matchUpId, winningSide } = final();
    const exchange = (side: number) => enter(matchUpId, scored(side), { allowChangePropagation: true });
    expect(exchange(3 - winningSide).success).toEqual(true);
    expect(enter(decider().matchUpId, { matchUpStatus: TO_BE_PLAYED }).success).toEqual(true);
    expect(enter(decider().matchUpId, scored(1)).success).toEqual(true);
    expect(exchange(winningSide).error).toMatchObject({ code: CANNOT_CHANGE_WINNING_SIDE.code });
    expect(decider().winningSide).toEqual(1);
  });
});
