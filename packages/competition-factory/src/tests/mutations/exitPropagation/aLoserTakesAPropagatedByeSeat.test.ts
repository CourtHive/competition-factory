import { getDrawDefinition, getDrawMatchUps } from '@Tests/testHarness/exitPropagation/transitions';
import { setSubscriptions } from '@Global/state/globalState';

import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants

import { DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS } from '@Constants/drawDefinitionConstants';

/**
 * A loser directed onto a seat a double exit's BYE took is placed there: `directLoser`'s `holdsPropagatedBye` clause.
 *
 * S2D item 6 asked whether the clause was still reachable once #5154 refused a direct double exit beside an unreached
 * seat. Instrumented on dev 2026-10-06, it decided a placement 700 times across 56 test files and in every census
 * window. Playing all 600 matrix cells with it switched off gave identical final draws. But the full suite found this
 * one: sweep seed 6141627 (COMPASS 16/14), shrunk from 30 steps to 6, every step legal. Without the clause, relabelling
 * `East|1|2`'s walkover as a default returns ERR_OCCUPIED_DRAW_POSITION after the draw had already changed
 * (`ERROR_IMPLIES_NO_MUTATION`), because the loser's seat holds a BYE the cascade put there, which the clause lets
 * them take.
 *
 * **2026-10-08: the BYE this sequence produced was itself a divergence.** After the clear of `East|1|3`, the occupant of
 * `West|2|1` had arrived past the `West|1|1` BYE carrying `East|1|2`'s walkover, and the `West|1|2` double walkover's
 * convergence stamp replaced that carried exit with `{ BYE }` from its paired previous matchUp (fixed in
 * `keepCarriedExitOnPairedSide`). Forward play — the same results without the `East|1|3` detour — leaves the carried
 * exit in place and the corrected path now does the same, so the seat is never a BYE. The `holdsPropagatedBye` clause
 * is still reached, and is pinned by `carriedExitProvenance.test.ts`'s seed 6141627 case, which fails without it.
 *
 * **Pending exits.** A winner is set only where a seat is held: after the clear, `West|1|2` holds `East|1|4`'s carrier
 * pending for `East|1|3`'s loser, and `West|2|1` holds the occupant's carried walkover pending for `West|1|2`'s winner,
 * so nobody reaches Southwest. Playing `East|1|3` brings the awaited participants: `West|1|2` is decided for its
 * arrival, who goes on into `West|2|1`, which is decided for them, and the walked-over occupant goes on over the loser
 * link to Southwest drawPosition 1. The relabel then runs over that state, as before.
 */
const drawId = 'loser-takes-propagated-bye';
const key = (m: any) => `${m.structureName}|${m.roundNumber}|${m.roundPosition}`;
const find = (k: string) => getDrawMatchUps(drawId).find((m: any) => key(m) === k);

function score(k: string, outcome: any) {
  const result: any = tournamentEngine.setMatchUpStatus({
    matchUpId: find(k).matchUpId,
    propagateExitStatus: true,
    outcome,
    drawId,
  });
  expect(result.error, k).toBeUndefined();
}

it('relabelling a walkover as a default after a cleared convergence keeps the seat and the draw valid', () => {
  setSubscriptions({});
  const config = { participantsCount: 14, propagateExitStatus: true, drawSize: 16, drawType: COMPASS, seed: 6141627 };
  expect(prepareDraw(config as any, drawId)).toEqual(true);

  score('East|1|7', { matchUpStatus: WALKOVER, winningSide: 2 });
  score('East|1|3', { matchUpStatus: WALKOVER, winningSide: 1 });
  score('East|1|2', { matchUpStatus: WALKOVER, winningSide: 1 });
  score('East|1|4', { matchUpStatus: WALKOVER, winningSide: 1 });
  score('East|1|3', { score: { scoreStringSide1: '', scoreStringSide2: '' }, matchUpStatus: TO_BE_PLAYED });

  const southwestSeat = () =>
    getDrawDefinition(drawId)
      .structures.find((structure: any) => structure.structureName === 'Southwest')
      .positionAssignments.find((assignment: any) => assignment.drawPosition === 1);
  // pending: the occupant's carried walkover awaits `West|1|2`'s winner, and nobody reaches Southwest
  const occupant = find('West|2|1').sides.find((side: any) => side.sideNumber === 1).participantId;
  expect(occupant).toBeDefined();
  for (const k of ['West|1|2', 'West|2|1']) {
    expect(find(k).matchUpStatus, k).toEqual(WALKOVER);
    expect(find(k).winningSide, k).toBeUndefined();
  }
  expect(southwestSeat().participantId).toBeUndefined();
  expect(southwestSeat().bye).toBeFalsy();

  // the awaited participants arrive: `West|2|1` is decided for the arrival, and the occupant goes on
  score('East|1|3', { winningSide: 1 });
  expect(find('West|1|2')).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1 });
  expect(find('West|2|1')).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });

  // CONTROL: Southwest's drawPosition 1 holds the occupant who carried `East|1|2`'s walkover — as forward play leaves it
  expect(southwestSeat().participantId).toEqual(occupant);
  expect(southwestSeat().bye).toBeFalsy();

  // the relabel to a default succeeds over that state, and the draw stays valid
  score('East|1|2', { matchUpStatus: DEFAULTED, winningSide: 1 });
  expect(southwestSeat().participantId).toBeDefined();
  expect(southwestSeat().bye).toBeFalsy();
  expect((tournamentEngine.getDrawInconsistencies({ drawId }) as any).valid).toEqual(true);
});
