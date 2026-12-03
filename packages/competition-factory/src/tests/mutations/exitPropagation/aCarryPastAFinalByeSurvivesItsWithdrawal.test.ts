import { getDrawDefinition, getDrawMatchUps } from '@Tests/testHarness/exitPropagation/transitions';
import { getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import { setSubscriptions } from '@Global/state/globalState';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { DEFAULTED, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS } from '@Constants/drawDefinitionConstants';

/**
 * A CARRY PAST A BYE IN A STRUCTURE'S LAST ROUND SURVIVES THE BYE'S WITHDRAWAL.
 *
 * The ninth at-scale run's only stall, census seed 20318646 (COMPASS 8/8, `propagateExitStatus`, every arm), shrunk to
 * nine steps. Zoe defaults out of `East|1|3` and carries it into `West|1|2`. Nobody holds `West|1|2`'s other seat until
 * `East|1|4` is played, so the default waits there: DEFAULTED with no winningSide, and Zoe goes no further. When
 * `East|1|4`'s loser arrives, `West|1|2` is decided for them and Zoe goes on as its loser into `South|1|1`, the South
 * FINAL, where a BYE stands (placed by `East|1|1`'s double walkover). RULE 1 carries an exit past a BYE to wherever the
 * carrier lands, but a final has nowhere further, so the carry is recorded beside the BYE.
 *
 * Re-scoring `East|1|1` withdraws the BYE, and `South|1|1` re-derives to the default Zoe holds. The seat that would win
 * it is empty until `West|1|1`'s loser arrives, so it is pending; the arrival wins it. Both orders (the BYE first, or
 * Zoe seated first and the BYE arriving after) reach the same state. Before the carry was recorded, the withdrawal left
 * Zoe in `South|1|1` as an ordinary participant: it was played, which made `West|1|2`'s downstream active, so the
 * double walkover `East|1|4`'s walkover brought there was refused AFTER the direction had written, and `West|2|1`
 * stalled.
 */
const key = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;
const CONFIG = { drawType: COMPASS, propagateExitStatus: true, participantsCount: 8, seed: 20318646, drawSize: 8 };

function play(drawId: string, steps: [string, any][]) {
  setSubscriptions({});
  expect(prepareDraw(CONFIG, drawId)).toEqual(true);
  const refusedAfterMutating: string[] = [];
  for (const [coordinates, outcome] of steps) {
    const target = getDrawMatchUps(drawId).find((matchUp: any) => key(matchUp) === coordinates);
    expect(target, coordinates).toBeDefined();
    const before = JSON.stringify(getDrawDefinition(drawId));
    const result: any = tournamentEngine.setMatchUpStatus({
      propagateExitStatus: true,
      matchUpId: target.matchUpId,
      outcome,
      drawId,
    });
    if (result.error && JSON.stringify(getDrawDefinition(drawId)) !== before) refusedAfterMutating.push(coordinates);
  }
  const matchUps = getDrawMatchUps(drawId);
  const at = (coordinates: string) => matchUps.find((matchUp: any) => key(matchUp) === coordinates);
  const winnerName = (matchUp: any) =>
    matchUp.sides.find((side: any) => side.sideNumber === matchUp.winningSide)?.participant?.participantName;
  return { at, winnerName, refusedAfterMutating };
}

describe('a carry past a BYE in a structure final survives the BYE', () => {
  const zoeCarriesIntoSouth: [string, any][] = [
    ['East|1|2', { winningSide: 2 }],
    ['East|1|3', { matchUpStatus: DEFAULTED, winningSide: 1 }],
  ];

  const arrival: [string, any] = ['East|1|4', { winningSide: 1 }];
  const bye: [string, any] = ['East|1|1', { matchUpStatus: DOUBLE_WALKOVER }];

  it('the default Zoe carries into West|1|2 waits there until East|1|4 is played', () => {
    const { at } = play('final-bye-pending', [bye, ...zoeCarriesIntoSouth]);
    const west = at('West|1|2');
    expect(west.matchUpStatus).toEqual(DEFAULTED);
    expect(west.winningSide).toBeUndefined();
    const south = at('South|1|1');
    expect(south.sides.some((side: any) => side.participant?.participantName === 'Zoe Runciter')).toEqual(false);
  });

  it.each([
    ['the BYE stands first', [bye, ...zoeCarriesIntoSouth, arrival]],
    ['Zoe is seated first', [...zoeCarriesIntoSouth, arrival, bye]],
  ])('%s: withdrawing the BYE leaves South|1|1 DEFAULTED by the exit Zoe carries', (_, steps: any) => {
    const drawId = `final-bye-${steps[0][0]}`;
    // the arrival in West|1|2 wins it, and Zoe goes on beside the BYE carrying her default
    let { at } = play(drawId, steps);
    expect(at('West|1|2').winningSide).toEqual(2);
    let south = at('South|1|1');
    let zoe = south.sides.find((side: any) => side.participant?.participantName === 'Zoe Runciter');
    expect(zoe).toBeDefined();
    expect(south.sideExitProvenance[zoe.sideNumber].matchUpStatus).toEqual(DEFAULTED);

    // pending: the BYE is withdrawn, and the side without the exit is empty until West|1|1's loser arrives
    ({ at } = play(drawId, [...steps, ['East|1|1', { winningSide: 1 }]]));
    south = at('South|1|1');
    expect(south.matchUpStatus).toEqual(DEFAULTED);
    zoe = south.sides.find((side: any) => side.participant?.participantName === 'Zoe Runciter');
    expect(zoe).toBeDefined();
    expect(south.winningSide).toBeUndefined();
    expect(south.sides.find((side: any) => side.sideNumber !== zoe.sideNumber).participant).toBeUndefined();
    expect(south.sideExitProvenance[zoe.sideNumber].matchUpStatus).toEqual(DEFAULTED);

    // resolved: West|1|1's loser arrives on the empty side and wins the default
    ({ at } = play(drawId, [...steps, ['East|1|1', { winningSide: 1 }], ['West|1|1', { winningSide: 1 }]]));
    const westLoser = at('West|1|1').sides.find((side: any) => side.sideNumber === 2).participant.participantName;
    south = at('South|1|1');
    expect(south.matchUpStatus).toEqual(DEFAULTED);
    expect(south.winningSide).toEqual(3 - zoe.sideNumber);
    expect(south.sides.find((side: any) => side.sideNumber === south.winningSide).participant.participantName).toEqual(
      westLoser,
    );
    expect(south.sideExitProvenance[zoe.sideNumber].matchUpStatus).toEqual(DEFAULTED);
  });

  it('census 20318646: the walkover that meets the default converges, and nothing is stranded', () => {
    const { at, winnerName, refusedAfterMutating } = play('final-bye-census', [
      ['East|1|1', { matchUpStatus: DOUBLE_WALKOVER }],
      ...zoeCarriesIntoSouth,
      ['East|1|1', { winningSide: 1 }],
      ['West|1|1', { winningSide: 2 }],
      // South|1|1 holds only West|1|1's loser while Zoe's default waits in West|1|2: a played result there is refused,
      // and writes nothing
      ['South|1|1', { matchUpStatus: 'RETIRED', winningSide: 1, score: { sets: [{ side1Score: 6, side2Score: 3 }] } }],
      ['East|2|1', { winningSide: 1 }],
      ['East|1|4', { matchUpStatus: WALKOVER, winningSide: 2 }],
      ['East|2|2', { matchUpStatus: DOUBLE_WALKOVER }],
    ]);
    expect(refusedAfterMutating).toEqual([]);
    expect(at('West|1|2').matchUpStatus).toEqual(DOUBLE_WALKOVER);
    const final = at('West|2|1');
    expect(final.matchUpStatus).toEqual(WALKOVER);
    expect(winnerName(final)).toEqual('Nicole Swift');

    const drawDefinition = getDrawDefinition('final-bye-census');
    const integrity: any = getDrawInconsistencies({ drawDefinition, drawId: 'final-bye-census' });
    expect(integrity.inconsistencies ?? []).toEqual([]);
    expect(integrity.valid).toEqual(true);
  });
});
