import { getDrawDefinition, getDrawMatchUps } from '@Tests/testHarness/exitPropagation/transitions';
import { getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import { setSubscriptions } from '@Global/state/globalState';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { BYE, COMPLETED, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { CANNOT_CHANGE_OUTCOME } from '@Constants/errorConditionConstants';
import { OLYMPIC } from '@Constants/drawDefinitionConstants';

/**
 * AN EXIT INTO A SEAT STILL AWAITING ITS PARTICIPANT WAITS FOR THE ARRIVAL (census F2, group 2).
 *
 * OLYMPIC 16/16, `allowChangePropagation`, census seed 20496362. Italo walks over in `East|1|7` and carries the
 * walkover into `West|1|4`, whose other seat awaits the loser of `East|1|8`. The exit is pending: `West|1|4` holds a
 * WALKOVER with no winningSide, nobody advances to `West|2|2`, and Italo is not yet sent on to `South|1|2`.
 *
 * When the awaited participant arrives the exit resolves. America, losing `East|1|8` as played, takes the seat, is
 * awarded Italo's walkover and advances to `West|2|2`; Italo goes on over the loser link to `South|1|2`, where Uhura is
 * awarded his walkover, and Uhura then beats Nicole in `South|2|1`. If America instead arrives carrying a walkover of
 * her own, the two converge into a DOUBLE_WALKOVER (RULE 4): Nikola is awarded the produced walkover in `West|2|2`, and
 * `South|1|2` is owed a BYE.
 *
 * A correction keeps the kind a recorded result fixed (`correctionKindChange`). Once Uhura has played on from the
 * award, relabelling `East|1|7`'s walkover as a played win would take back that award and leave Uhura in the recorded
 * `South|2|1` over an undecided `South|1|2`: refused, over an untouched draw.
 *
 * And the convergence comes apart with its origin. Re-entering America's `East|1|8` walkover as a played loss dissolves
 * the double walkover: the corrected draw is the one the played loss entered first leaves.
 */
const key = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;
const CONFIG = { drawType: OLYMPIC, propagateExitStatus: true, participantsCount: 16, drawSize: 16, seed: 20496362 };
type Step = [string, any];

const SETUP: Step[] = [
  ['East|1|6', { winningSide: 1 }],
  ['East|1|1', { winningSide: 1 }],
  ['East|1|2', { winningSide: 2 }],
  ['East|1|4', { winningSide: 1 }],
  ['East|1|5', { winningSide: 1 }],
  ['East|1|7', { matchUpStatus: WALKOVER, winningSide: 1 }],
  ['West|1|1', { winningSide: 1 }],
  ['East|1|3', { winningSide: 2 }],
  ['West|1|2', { matchUpStatus: WALKOVER, winningSide: 2 }],
  ['West|1|3', { winningSide: 2 }],
];

const at = (drawId: string, coordinates: string) =>
  getDrawMatchUps(drawId).find((matchUp: any) => key(matchUp) === coordinates);

function apply(drawId: string, [coordinates, outcome]: Step) {
  const target = at(drawId, coordinates);
  expect(target, coordinates).toBeDefined();
  const before = JSON.stringify(getDrawDefinition(drawId));
  const result = tournamentEngine.setMatchUpStatus({
    allowChangePropagation: true,
    propagateExitStatus: true,
    matchUpId: target.matchUpId,
    outcome,
    drawId,
  });
  return { error: result.error, mutated: JSON.stringify(getDrawDefinition(drawId)) !== before };
}

function play(drawId: string) {
  setSubscriptions({});
  expect(prepareDraw(CONFIG, drawId)).toEqual(true);
  for (const step of SETUP) expect(apply(drawId, step).error, step[0]).toBeUndefined();
}

const participantIds = (matchUp: any) => (matchUp.sides ?? []).map((side: any) => side?.participantId).filter(Boolean);
const consistent = (drawId: string) =>
  expect(getDrawInconsistencies({ drawDefinition: getDrawDefinition(drawId) }).inconsistencies ?? []).toEqual([]);

const participantIn = (matchUp: any, sideNumber: number) =>
  matchUp.sides.find((side: any) => side.sideNumber === sideNumber)?.participantId;

it('an exit into a seat awaiting its participant is pending until the arrival, which it is decided for', () => {
  play('arrival');
  const italo = participantIn(at('arrival', 'East|1|7'), 2);
  const america = participantIn(at('arrival', 'East|1|8'), 2);

  const pending = at('arrival', 'West|1|4');
  expect(pending.matchUpStatus).toEqual(WALKOVER);
  expect(pending.winningSide).toBeUndefined();
  expect(participantIds(pending)).toEqual([italo]);
  expect(participantIds(at('arrival', 'West|2|2'))).not.toContain(italo);
  expect(participantIds(at('arrival', 'South|1|2'))).not.toContain(italo);
  consistent('arrival');

  expect(apply('arrival', ['East|1|8', { winningSide: 1 }]).error).toBeUndefined();

  const decided = at('arrival', 'West|1|4');
  expect(decided.matchUpStatus).toEqual(WALKOVER);
  expect(participantIn(decided, decided.winningSide)).toEqual(america);
  expect(participantIds(at('arrival', 'West|2|2'))).toContain(america);
  const carried = at('arrival', 'South|1|2');
  expect(carried.matchUpStatus).toEqual(WALKOVER);
  expect(participantIds(carried)).toContain(italo);
  expect(participantIn(carried, carried.winningSide)).not.toEqual(italo);
  consistent('arrival');
});

it('an arrival carrying a walkover of its own converges with the pending exit into a double walkover', () => {
  play('converged');
  const nikola = participantIn(at('converged', 'West|1|3'), 2);

  expect(apply('converged', ['East|1|8', { matchUpStatus: WALKOVER, winningSide: 1 }]).error).toBeUndefined();

  const converged = at('converged', 'West|1|4');
  expect(converged.matchUpStatus).toEqual(DOUBLE_WALKOVER);
  expect(converged.winningSide).toBeUndefined();
  const produced = at('converged', 'West|2|2');
  expect(produced.matchUpStatus).toEqual(WALKOVER);
  expect(participantIn(produced, produced.winningSide)).toEqual(nikola);
  expect(at('converged', 'South|1|2').matchUpStatus).toEqual(BYE);
  consistent('converged');
});

it('a relabel that would take back an award whose winner played on is refused over an untouched draw', () => {
  play('relabel');
  expect(apply('relabel', ['East|1|8', { winningSide: 1 }]).error).toBeUndefined();
  expect(apply('relabel', ['South|2|1', { winningSide: 2 }]).error).toBeUndefined();
  expect(at('relabel', 'South|2|1').matchUpStatus).toEqual(COMPLETED);

  const refused = apply('relabel', ['East|1|7', { winningSide: 1 }]);
  expect(refused.error).toEqual(CANNOT_CHANGE_OUTCOME);
  expect(refused.mutated).toEqual(false);
  consistent('relabel');
});

it('a convergence is dissolved when its arrival is re-entered as played, leaving the draw the played loss enters', () => {
  const summary = (drawId: string) =>
    ['West|1|4', 'West|2|2', 'West|3|1', 'South|1|2'].map((coordinates) => {
      const matchUp = at(drawId, coordinates);
      return [matchUp.matchUpStatus, matchUp.winningSide, participantIds(matchUp)];
    });

  play('entered');
  expect(apply('entered', ['East|1|8', { winningSide: 1 }]).error).toBeUndefined();
  const entered = summary('entered');

  play('withdrawn');
  expect(apply('withdrawn', ['East|1|8', { matchUpStatus: WALKOVER, winningSide: 1 }]).error).toBeUndefined();
  expect(at('withdrawn', 'West|1|4').matchUpStatus).toEqual(DOUBLE_WALKOVER);
  const relabelled = apply('withdrawn', ['East|1|8', { winningSide: 1 }]);
  expect(relabelled.error).toBeUndefined();

  const twoTwo = at('withdrawn', 'West|2|2');
  expect(twoTwo.matchUpStatus).toEqual(TO_BE_PLAYED);
  expect(twoTwo.winningSide).toBeUndefined();
  expect(summary('withdrawn')).toEqual(entered);
  consistent('withdrawn');
});
