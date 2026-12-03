import { getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';
import { setSubscriptions } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { CANNOT_CHANGE_WINNING_SIDE } from '@Constants/errorConditionConstants';
import { DEFAULTED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS } from '@Constants/drawDefinitionConstants';

/**
 * **An exit a TD records against a winner is a result downstream of the matchUp that winner came from —
 * even when the other side is still empty.**
 *
 * Census seed 9000477 (COMPASS 32/29), three steps: `East|1|3` is decided, `East|2|2` (its winner on side 1,
 * side 2 still waiting on `East|1|4`) is recorded as a WALKOVER against side 1, and `East|1|3` is then flipped.
 * The flip was once ACCEPTED: the walkover recorded against one player was then held by the other, and the
 * first stayed in North as its loser (WINNER_NOT_ADVANCED).
 *
 * An exit to an empty side waits for the opponent: it is recorded PENDING, with no winningSide, on the exiting
 * side's provenance, which names `East|2|2` itself as its source. That provenance is what tells the recorded exit
 * from a produced or carried one, so the pending exit is active against the source its exiting participant came from.
 *
 * Every cell records the exit against the `East|1|3` winner on a vacant opponent: it waits pending, nobody goes on
 * to `East|3|1` or North, and flipping `East|1|3` is refused with the draw unchanged and consistent. When `East|1|4`
 * delivers the awaited participant, the arrival wins the exit and advances, and the recorded loser goes to North.
 * Both exit statuses.
 */
const drawId = 'recorded-exit';
const generate = () => {
  setSubscriptions({});
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: COMPASS, drawSize: 32, participantsCount: 29, drawId }],
    nonRandom: 9000477,
    setState: true,
  });
};
const find = (roundNumber: number, roundPosition: number) =>
  tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps.find(
      (m: any) => m.structureName === 'East' && m.roundNumber === roundNumber && m.roundPosition === roundPosition,
    );
const drawState = () => JSON.stringify(tournamentEngine.getEvent({ drawId }).drawDefinition.structures);
const inconsistencies = () => {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  return getDrawInconsistencies({ drawDefinition }).inconsistencies?.map((i: any) => i.issueType) ?? [];
};

const holdingIn = (structureName: string) =>
  tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps.filter((m: any) => m.structureName === structureName)
    .flatMap((m: any) => m.sides?.map((side: any) => side.participantId).filter(Boolean) ?? []);

const CELLS = [WALKOVER, DEFAULTED].map((matchUpStatus) => ({ matchUpStatus }));

it.each(CELLS)(
  '$matchUpStatus at East|2|2 to its vacant side waits pending, and East|1|3 cannot be flipped',
  ({ matchUpStatus }) => {
    generate();
    let result: any = tournamentEngine.setMatchUpStatus({
      matchUpId: find(1, 3).matchUpId,
      outcome: { winningSide: 2 },
      drawId,
    });
    expect(result.success).toEqual(true);

    // the precondition: the East|1|3 winner sits alone in East|2|2
    let target = find(2, 2);
    expect(target.sides.filter((side: any) => side.participantId).length).toEqual(1);
    expect(target.sides.find((side: any) => side.sideNumber === 1).participantId).toBeDefined();

    result = tournamentEngine.setMatchUpStatus({
      outcome: { matchUpStatus, winningSide: 2 },
      matchUpId: target.matchUpId,
      propagateExitStatus: true,
      drawId,
    });
    expect(result.success).toEqual(true);
    expect(inconsistencies()).toEqual([]);

    // PENDING: the exit is recorded with no winningSide, and nobody has gone on from it
    target = find(2, 2);
    expect(target.matchUpStatus).toEqual(matchUpStatus);
    expect(target.winningSide).toBeUndefined();
    expect(find(3, 1).sides.some((side: any) => side.participantId)).toEqual(false);
    expect(holdingIn('North')).toEqual([]);

    // the exit is active against the source its exiting participant came from: the flip is refused, writing nothing
    const exitedId = target.sides.find((side: any) => side.participantId).participantId;
    const before = drawState();
    result = tournamentEngine.setMatchUpStatus({
      matchUpId: find(1, 3).matchUpId,
      outcome: { winningSide: 1 },
      drawId,
    });
    expect(result.error).toEqual(CANNOT_CHANGE_WINNING_SIDE);
    expect(drawState()).toEqual(before);
    expect(inconsistencies()).toEqual([]);

    // RESOLVED: the awaited participant arrives from East|1|4, wins the exit and advances; the exited one goes to North
    result = tournamentEngine.setMatchUpStatus({
      matchUpId: find(1, 4).matchUpId,
      outcome: { winningSide: 1 },
      drawId,
    });
    expect(result.success).toEqual(true);
    const arrivalId = find(1, 4).sides.find((side: any) => side.sideNumber === 1).participantId;
    target = find(2, 2);
    expect(target.matchUpStatus).toEqual(matchUpStatus);
    expect(target.sides.find((side: any) => side.sideNumber === target.winningSide).participantId).toEqual(arrivalId);
    expect(find(3, 1).sides.map((side: any) => side.participantId)).toContain(arrivalId);
    expect(holdingIn('North')).toContain(exitedId);
    expect(inconsistencies()).toEqual([]);
  },
);
