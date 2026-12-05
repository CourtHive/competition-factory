import { getDrawMatchUps } from '@Tests/testHarness/exitPropagation/transitions';
import { setSubscriptions } from '@Global/state/globalState';

import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it, vi } from 'vitest';

// constants and types
import { DEFAULTED, DOUBLE_DEFAULT } from '@Constants/matchUpStatusConstants';

import { CURTIS_CONSOLATION } from '@Constants/drawDefinitionConstants';

/**
 * 2a (outcome v2, after-1c ruling): a loser carrying an exit into its loser matchUp, where a PENDING exit a double exit
 * produced stands on the other side with no winner. v1 converges them by `progressExitStatus` RULE 4 (its gate asks
 * whether the opponent has itself exited, not who won), writing the double exit through `setMatchUpState` with its
 * score blank, then produces on from it. v2 plans the same convergence (`convergenceAt`'s pending landing).
 *
 * The early-exit census arm (`exitBeforeArrivalCensus`), CURTIS_CONSOLATION 32/31 seed 9700109, first caught v2's
 * convergence leaving the landing's score absent where v1 blanks it. Its shrunk schedule defaulted `Main|3|x` before
 * either opponent had arrived; a winner is set only where a seat is held, so those defaults now wait, pending, and
 * nothing reached `Consolation 2`. Re-pinned on the same draw with every seat held when its exit is entered: rounds one
 * and two played, `Main|3|1` and `Main|3|2` defaulted, their losers carrying the defaults into `Consolation 2|1|1`,
 * where they converge into the double default that produces the pending landing.
 */

const entries = vi.hoisted(() => ({ cascades: 0 }));

vi.mock('@Mutate/drawDefinitions/positionGovernor/doubleExitAdvancement', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    doubleExitAdvancement: (args: any) => {
      entries.cascades += 1;
      return actual.doubleExitAdvancement(args);
    },
  };
});

const drawId = 'pending-landing-convergence';
const key = (m: any) => `${m.structureName}|${m.roundNumber}|${m.roundPosition}`;
const find = (k: string) => getDrawMatchUps(drawId).find((m: any) => key(m) === k);

const played = (round: number, positions: number[]): [string, any][] =>
  positions.map((position) => [`Main|${round}|${position}`, { winningSide: 1 }]);
const STEPS: [string, any][] = [
  // `Main|1|1` is the draw's BYE
  ...played(1, [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]),
  ...played(2, [1, 2, 3, 4, 5, 6, 7, 8]),
  // both seats held: each default is decided, and its loser carries it into `Consolation 2|1|1`
  ['Main|3|1', { matchUpStatus: DEFAULTED, winningSide: 1 }],
  ['Main|3|2', { matchUpStatus: DEFAULTED, winningSide: 1 }],
  ...played(3, [3, 4]),
];

function play() {
  setSubscriptions({});
  const config = { participantsCount: 31, propagateExitStatus: true, drawSize: 32, drawType: CURTIS_CONSOLATION };
  expect(prepareDraw({ ...config, seed: 9700109 } as any, drawId)).toEqual(true);
  for (const [k, outcome] of STEPS)
    tournamentEngine.setMatchUpStatus({ matchUpId: find(k).matchUpId, propagateExitStatus: true, outcome, drawId });

  // CONTROL: the landing holds a pending default a double default produced, nobody winning it, and the matchUp after
  // it holds that exit's reservation (the landing's own position, advanced ahead of the arrival it awaits)
  const landing = find('Consolation 2|2|1');
  expect([landing.matchUpStatus, landing.winningSide, landing.drawPositions]).toEqual([DEFAULTED, undefined, [1]]);
  expect(Object.keys(landing.sideExitProvenance)).toEqual(['2']);
  expect(landing.sideExitProvenance[2].previousMatchUpStatus).toEqual(DOUBLE_DEFAULT);
  expect(find('Consolation 2|3|1').drawPositions).toEqual([1]);

  entries.cascades = 0;
  const result: any = tournamentEngine.setMatchUpStatus({
    outcome: { matchUpStatus: DEFAULTED, winningSide: 2 },
    matchUpId: find('Main|4|2').matchUpId,
    propagateExitStatus: true,
    drawId,
  });
  expect(result.error).toBeUndefined();
  const converged = find('Consolation 2|2|1');
  const onward = find('Consolation 2|3|1');
  const draw = getDrawMatchUps(drawId)
    .map(({ matchUpId, matchUpStatus, winningSide, drawPositions, sideExitProvenance, score, matchUpStatusCodes }) =>
      JSON.stringify({
        matchUpId,
        matchUpStatus,
        winningSide,
        drawPositions,
        sideExitProvenance,
        score,
        matchUpStatusCodes,
      }),
    )
    .sort();
  return { converged, onward, draw, cascades: entries.cascades };
}

it('a carried default onto a pending produced default converges as v1 writes it, planned by v2', () => {
  const v1 = play();
  const v2 = play();

  // the two defaults meet: a DOUBLE_DEFAULT nobody wins, its score blank (`setMatchUpState`'s nested score write;
  // the draws below compare every score byte for byte)
  expect(v1.converged.matchUpStatus).toEqual(DOUBLE_DEFAULT);
  expect(v1.converged.winningSide).toBeUndefined();
  expect(v1.converged.score?.scoreStringSide1 || v1.converged.score?.scoreStringSide2).toBeFalsy();
  // the reservation is taken back (`withdrawOwnAdvancement`) and the produced default stands pending, no position
  expect([v1.onward.matchUpStatus, v1.onward.winningSide, v1.onward.drawPositions ?? []]).toEqual([
    DEFAULTED,
    undefined,
    [],
  ]);
  expect(v2.draw).toEqual(v1.draw);

  // v1 cascades through `doubleExitAdvancement`; under v2 the call is planned and v1 never runs
  expect(v2.cascades).toEqual(0);
});
