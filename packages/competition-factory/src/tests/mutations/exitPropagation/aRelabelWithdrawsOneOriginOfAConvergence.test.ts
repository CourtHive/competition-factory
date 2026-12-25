import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';
import { setSubscriptions } from '@Global/state/globalState';

import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { expect, it, vi } from 'vitest';

// constants
import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';

import { CANNOT_CHANGE_OUTCOME } from '@Constants/errorConditionConstants';
import {
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  CONSOLATION,
  COMPASS,
  MAIN,
} from '@Constants/drawDefinitionConstants';

/**
 * F2: a relabel withdraws ONE origin of a converged exit (census 9000008).
 *
 * The losers of `Main|1|1` and `Main|1|2` both carry a walkover into `Consolation|1|1`, where the two exits
 * converge to a DOUBLE_WALKOVER, which produces a pending WALKOVER in `Consolation|2|1`. Re-entering `Main|1|1` as a
 * played result, the winner unchanged, withdraws its carry (the 2026-10-02 relabel ruling). Before, a convergence
 * was left as it stood. Now only this origin's entry goes: `Consolation|1|1` re-derives to the kept origin's
 * WALKOVER, its carrier (`Main|1|2`'s loser) loses it, and `Main|1|1`'s loser, no longer exiting, wins it and
 * advances, replacing what the double exit produced.
 *
 * Where the convergence's produced exit was won and its winner has played on, the convergence stands, as a clear
 * of the origin is refused there: withdrawing it would leave that winner a round on, advanced out of an undecided
 * matchUp.
 */
const DRAW_ID = 'relabel-convergence';

const at = (stage: string, roundNumber: number, roundPosition: number): any =>
  tournamentEngine
    .allDrawMatchUps({ drawId: DRAW_ID, inContext: true })
    .matchUps?.find(
      (matchUp: any) =>
        matchUp.stage === stage && matchUp.roundNumber === roundNumber && matchUp.roundPosition === roundPosition,
    );
const occupants = (matchUp: any) => matchUp.sides.map((side: any) => side.participantId).filter(Boolean);
const loserOf = (matchUp: any) =>
  matchUp.sides.find((side: any) => side.sideNumber === 3 - matchUp.winningSide)?.participantId;
const played = (winningSide: number) =>
  mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide }).outcome;

function setup() {
  setSubscriptions({});
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId: DRAW_ID, drawSize: 8, drawType: FIRST_MATCH_LOSER_CONSOLATION }],
    setState: true,
  });
}

function enter(matchUp: any, outcome: any) {
  const result: any = tournamentEngine.setMatchUpStatus({
    matchUpId: matchUp.matchUpId,
    propagateExitStatus: true,
    drawId: DRAW_ID,
    outcome,
  });
  expect(result.error).toBeUndefined();
}

function errors() {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId: DRAW_ID });
  return ((getDrawInconsistencies({ drawDefinition, drawId: DRAW_ID }) as any).inconsistencies ?? []).filter(
    (issue: any) => issue.severity === 'error',
  );
}

it('re-derives the convergence to the kept exit, which the relabelled loser wins and advances from', () => {
  setup();
  enter(at(MAIN, 1, 1), { matchUpStatus: WALKOVER, winningSide: 1 });
  enter(at(MAIN, 1, 2), { matchUpStatus: WALKOVER, winningSide: 1 });
  const relabelled = loserOf(at(MAIN, 1, 1));
  const carrier = loserOf(at(MAIN, 1, 2));
  // CONTROL: the two carried exits converged, and the double exit produced a pending walkover one round on
  expect(at(CONSOLATION, 1, 1).matchUpStatus).toEqual(DOUBLE_WALKOVER);
  expect(at(CONSOLATION, 2, 1).matchUpStatus).toEqual(WALKOVER);

  const recorder = vi.spyOn(recording, 'recordWholeCall');
  try {
    enter(at(MAIN, 1, 1), played(1));
    expect(recorder).not.toHaveBeenCalled();
  } finally {
    recorder.mockRestore();
  }

  const meeting = at(CONSOLATION, 1, 1);
  expect(meeting.matchUpStatus).toEqual(WALKOVER);
  expect(meeting.sides.find((side: any) => side.sideNumber === meeting.winningSide).participantId).toEqual(relabelled);
  expect(loserOf(meeting)).toEqual(carrier);
  // only the kept origin's entry stands, at its carrier's side
  expect(Object.values(meeting.sideExitProvenance).map((entry: any) => entry.sourceMatchUpId)).toEqual([
    at(MAIN, 1, 2).matchUpId,
  ]);
  // the produced walkover is gone, and the winner awaits an opponent there
  const next = at(CONSOLATION, 2, 1);
  expect(next.matchUpStatus).toEqual(TO_BE_PLAYED);
  expect(occupants(next)).toEqual([relabelled]);
  expect(errors()).toEqual([]);
});

it('the reverse label follows on a convergence: DOUBLE_DEFAULT becomes a DOUBLE_WALKOVER, and so does its product', () => {
  setup();
  enter(at(MAIN, 1, 1), { matchUpStatus: DEFAULTED, winningSide: 1 });
  enter(at(MAIN, 1, 2), { matchUpStatus: DEFAULTED, winningSide: 1 });
  // CONTROL
  expect(at(CONSOLATION, 1, 1).matchUpStatus).toEqual(DOUBLE_DEFAULT);
  expect(at(CONSOLATION, 2, 1).matchUpStatus).toEqual(DEFAULTED);

  enter(at(MAIN, 1, 1), { matchUpStatus: WALKOVER, winningSide: 1 });

  expect(at(CONSOLATION, 1, 1).matchUpStatus).toEqual(DOUBLE_WALKOVER);
  expect(at(CONSOLATION, 2, 1).matchUpStatus).toEqual(WALKOVER);
  expect(errors()).toEqual([]);
});

// An approved change of assertion (a correction keeps the kind a recorded result fixed): this relabel used to be
// ACCEPTED and leave the convergence standing. A result recorded downstream of the exit (the produced walkover's winner
// has played the final) fixes the kind of Main|1|1's outcome, so turning its walkover into a played result is now
// REFUSED over an untouched draw.
it('refuses relabelling the origin where the winner of what the convergence produced has played on', () => {
  setup();
  enter(at(MAIN, 1, 1), { matchUpStatus: WALKOVER, winningSide: 1 });
  enter(at(MAIN, 1, 2), { matchUpStatus: WALKOVER, winningSide: 1 });
  enter(at(MAIN, 1, 3), played(1));
  enter(at(MAIN, 1, 4), played(1));
  enter(at(CONSOLATION, 1, 2), played(1));
  enter(at(MAIN, 2, 1), played(1));
  enter(at(MAIN, 2, 2), played(1));
  // CONTROL: the produced walkover was won by the arriving loser of Main|2|1, who then won the final
  const produced = at(CONSOLATION, 2, 1);
  expect(produced.matchUpStatus).toEqual(WALKOVER);
  const advanced = produced.sides.find((side: any) => side.sideNumber === produced.winningSide).participantId;
  enter(at(CONSOLATION, 3, 1), played(1));
  expect(occupants(at(CONSOLATION, 3, 1))).toContain(advanced);

  const before = JSON.stringify(tournamentEngine.getEvent({ drawId: DRAW_ID }).drawDefinition);
  const result: any = tournamentEngine.setMatchUpStatus({
    matchUpId: at(MAIN, 1, 1).matchUpId,
    propagateExitStatus: true,
    outcome: played(1),
    drawId: DRAW_ID,
  });
  expect(result.error?.code).toEqual(CANNOT_CHANGE_OUTCOME.code);
  expect(JSON.stringify(tournamentEngine.getEvent({ drawId: DRAW_ID }).drawDefinition)).toEqual(before);

  expect(at(MAIN, 1, 1).matchUpStatus).toEqual(WALKOVER);
  expect(at(CONSOLATION, 1, 1).matchUpStatus).toEqual(DOUBLE_WALKOVER);
  expect(at(CONSOLATION, 2, 1).matchUpStatus).toEqual(WALKOVER);
  expect(at(CONSOLATION, 2, 1).winningSide).toEqual(produced.winningSide);
  expect(errors()).toEqual([]);
});

const byKey = (k: string): any =>
  tournamentEngine
    .allDrawMatchUps({ drawId: DRAW_ID, inContext: true })
    .matchUps?.find((m: any) => `${m.structureName}|${m.roundNumber}|${m.roundPosition}` === k);

/** a frozen-census seed's shrunk steps, through `prepareDraw`; every step is legal */
function prepareSeed(config: any) {
  setSubscriptions({});
  expect(prepareDraw(config, DRAW_ID)).toEqual(true);
}

function step(k: string, outcome: any) {
  const result: any = tournamentEngine.setMatchUpStatus({
    matchUpId: byKey(k).matchUpId,
    propagateExitStatus: true,
    drawId: DRAW_ID,
    outcome,
  });
  expect(result.error, k).toBeUndefined();
}

/**
 * Census w1 9000479, extended with the arrival the old rule did not need: East|1|7's carried walkover reached South|1|2
 * only once West|1|4 was awarded, and West|1|4 is now decided only when East|1|8's loser arrives there.
 */
it('a relabel that leaves its matchUp undecided withdraws the exit its loser carried on (census w1 9000479)', () => {
  prepareSeed({ participantsCount: 29, propagateExitStatus: true, drawSize: 32, drawType: COMPASS, seed: 9000479 });
  step('East|1|7', { matchUpStatus: WALKOVER, winningSide: 1 });
  step('East|1|6', { winningSide: 2 });
  step('East|1|5', { winningSide: 1 });
  step('West|1|3', { matchUpStatus: WALKOVER, winningSide: 1 });
  const westId = byKey('West|1|4').matchUpId;
  const sources = () => Object.values(byKey('South|1|2').sideExitProvenance ?? {}).map((e: any) => e.sourceMatchUpId);
  // PENDING: East|1|7's carried walkover waits in West|1|4 for East|1|8's loser, and West|1|3's loser carries a
  // walkover into South|1|2, where it waits opposite the seat West|1|4's loser will take
  expect(byKey('West|1|4').matchUpStatus).toEqual(WALKOVER);
  expect(byKey('West|1|4').winningSide).toBeUndefined();
  expect(byKey('South|1|2').matchUpStatus).toEqual(WALKOVER);
  expect(byKey('South|1|2').winningSide).toBeUndefined();
  expect(sources()).not.toContain(westId);

  // the arrival: East|1|8's loser takes West|1|4's walkover, and its carrier goes on to South|1|2 carrying it,
  // where the two exits converge
  step('East|1|8', { winningSide: 1 });
  const arrivalId = loserOf(byKey('East|1|8'));
  expect(byKey('West|1|4').matchUpStatus).toEqual(WALKOVER);
  expect(
    byKey('West|1|4').sides.find((side: any) => side.sideNumber === byKey('West|1|4').winningSide)?.participantId,
  ).toEqual(arrivalId);
  expect(byKey('South|1|2').matchUpStatus).toEqual(DOUBLE_WALKOVER);
  expect(sources()).toContain(westId);

  // East|1|7's walkover relabelled as played reverts West|1|4, and its loser's carry onward goes with it:
  // South|1|2 holds West|1|3's carried walkover alone, pending again
  step('East|1|7', { winningSide: 1 });
  expect(byKey('West|1|4').matchUpStatus).toEqual(TO_BE_PLAYED);
  expect(byKey('West|1|4').winningSide).toBeUndefined();
  expect(sources()).not.toContain(westId);
  expect(byKey('South|1|2').matchUpStatus).toEqual(WALKOVER);
  expect(byKey('South|1|2').winningSide).toBeUndefined();
  expect(errors()).toEqual([]);

  // and the next relabel, withdrawing the other origin, leaves nothing stranded
  step('West|1|3', { winningSide: 1 });
  expect(errors()).toEqual([]);
});

it('a convergence whose other exit was PRODUCED by a double exit re-runs that production: the loser wins it (census w2 9100377)', () => {
  prepareSeed({
    drawType: MODIFIED_FEED_IN_CHAMPIONSHIP,
    propagateExitStatus: true,
    participantsCount: 11,
    seed: 9100377,
    drawSize: 16,
  });
  step('Main|1|4', { winningSide: 2 });
  step('Main|1|5', { winningSide: 1 });
  step('Main|2|2', { winningSide: 2 });
  step('Consolation|2|3', { matchUpStatus: DOUBLE_WALKOVER });
  step('Main|1|2', { winningSide: 1 });
  step('Main|2|1', { matchUpStatus: WALKOVER, winningSide: 1 });
  // CONTROL: the loser's carried walkover converged with the walkover Consolation|2|3's double exit produced
  const converged = byKey('Consolation|3|2');
  expect(converged.matchUpStatus).toEqual(DOUBLE_WALKOVER);
  const loser = loserOf(byKey('Main|2|1'));
  const loserSide = converged.sides.find((side: any) => side.participantId === loser)?.sideNumber;
  expect(loserSide).toBeDefined();
  // status, winner, positions and occupants; not the codes, a display tenant the two paths leave differently (the
  // relabel keeps the convergence's `WO` on the exiting side, forward play writes none there)
  const projection = (k: string) => {
    const m = byKey(k);
    return [m.matchUpStatus, m.winningSide, m.drawPositions, occupants(m)];
  };

  step('Main|2|1', { winningSide: 1 });
  // The relabelled loser is a participant standing opposite a PRODUCED exit, pending: by RULE 2 they win it and go on.
  // The settle replays the kept origin's production rather than a carry (F2). Until then this
  // convergence stood, because a produced exit has no carrier for the settle to direct.
  const settled = byKey('Consolation|3|2');
  expect(settled.matchUpStatus).toEqual(WALKOVER);
  expect(settled.winningSide).toEqual(loserSide);
  expect(settled.sideExitProvenance?.[3 - loserSide]?.previousMatchUpStatus).toEqual(DOUBLE_WALKOVER);
  expect(occupants(byKey('Consolation|4|1'))).toContain(loser);
  expect(byKey('Consolation|4|1').matchUpStatus).toEqual(TO_BE_PLAYED);
  expect(errors()).toEqual([]);
  const relabelled = ['Consolation|3|2', 'Consolation|4|1'].map(projection);

  // and it is the state forward play reaches: the same draw with Main|2|1 entered as a played win from the start
  prepareSeed({
    drawType: MODIFIED_FEED_IN_CHAMPIONSHIP,
    propagateExitStatus: true,
    participantsCount: 11,
    seed: 9100377,
    drawSize: 16,
  });
  step('Main|1|4', { winningSide: 2 });
  step('Main|1|5', { winningSide: 1 });
  step('Main|2|2', { winningSide: 2 });
  step('Consolation|2|3', { matchUpStatus: DOUBLE_WALKOVER });
  step('Main|1|2', { winningSide: 1 });
  step('Main|2|1', { winningSide: 1 });
  expect(['Consolation|3|2', 'Consolation|4|1'].map(projection)).toEqual(relabelled);
});
