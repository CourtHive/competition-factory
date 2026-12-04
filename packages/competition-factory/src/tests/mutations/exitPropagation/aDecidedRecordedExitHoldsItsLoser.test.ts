import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { afterEach, expect, it } from 'vitest';

// constants
import { CANNOT_CHANGE_WINNING_SIDE, INCOMPATIBLE_MATCHUP_STATUS } from '@Constants/errorConditionConstants';
import { DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { topicConstants } from '@Constants/topicConstants';
import {
  CURTIS_CONSOLATION,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';

/**
 * A DECIDED RECORDED EXIT HOLDS ITS LOSER'S SOURCE — found by randomized testing.
 *
 * A director may record a walkover or default before the second opponent arrives: `Main|2|2` WALKOVER won by side 1,
 * entered while only `Main|1|4`'s winner stands there. The exit names that participant as the one who walked over.
 * When `Main|1|3`'s winner arrives the exit is awarded to them and they advance into `Main|3|1`.
 *
 * The exit's provenance names `Main|2|2` itself as its source, and once the award gave the matchUp a winningSide the
 * activity test read that provenance as a CARRIED exit, which is inert. So `Main|1|4`, the source the walked-over
 * participant came from, read as having nothing active downstream:
 *
 * - re-scored to its other winner, it was accepted: the new winner joined the decided walkover as its loser and was
 *   advanced into `Main|3|1` beside the walkover's winner (TWO_POSITIONS_FROM_ONE_FEEDER);
 * - cleared, it was accepted: `Main|2|2` went back to a pending exit with its winner still advanced, and clearing the
 *   walkover then left that winner in `Main|3|1` out of an undecided matchUp (ADVANCED_FROM_UNDECIDED).
 *
 * Entered after the arrival, the same walkover holds `Main|1|4`: its winner change is refused
 * `ERR_UNCHANGED_CANNOT_CHANGE_WINNING_SIDE` (row 14 of the outcome pipeline) and its clear
 * `ERR_INCOMPATIBLE_MATCHUP_STATUS` (row 9). A recorded exit is a result a director entered, whichever order the
 * opponent arrived in, so both orders now refuse alike, before any write (the predicate is `carriedHere` in
 * `isActiveDownstream`). `Main|1|3`, whose winner took the award and advanced, is held in both orders too. The opponent
 * may arrive by a played win or by an exit of their own.
 */

const drawId = 'decided-recorded-exit';
const PLAYED = { winningSide: 1 };
const BY_WALKOVER = { matchUpStatus: WALKOVER, winningSide: 1 };
const BY_DEFAULT = { matchUpStatus: DEFAULTED, winningSide: 1 };
const CLEAR = { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } };

let notices: string[] = [];
const subscriptions = Object.fromEntries(
  Object.values(topicConstants).map((topic: any) => [topic, () => notices.push(topic)]),
);

afterEach(() => setSubscriptions({ subscriptions: {} }));

function generate({ drawType, drawSize = 8, propagateExitStatus = false }: any) {
  setSubscriptions({ subscriptions: {} });
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType, drawSize, drawId }],
    setState: true,
    nonRandom: 1,
  });
  setSubscriptions({ subscriptions });
  return propagateExitStatus;
}

const mainMatchUp = (roundNumber: number, roundPosition: number): any =>
  tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps?.find(
      (matchUp) =>
        matchUp.structureName === 'Main' &&
        matchUp.roundNumber === roundNumber &&
        matchUp.roundPosition === roundPosition,
    );

const outcomeOf = (roundNumber: number, roundPosition: number) => {
  const { matchUpStatus, winningSide } = mainMatchUp(roundNumber, roundPosition);
  return { matchUpStatus, winningSide };
};

function expectClean() {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const matchUps = tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
  expect(getDrawInconsistencies({ drawDefinition }).inconsistencies ?? []).toEqual([]);
  expect(getInvariantViolations({ matchUps, drawDefinition })).toEqual([]);
}

function call(propagateExitStatus: boolean, [roundNumber, roundPosition]: number[], outcome: any) {
  notices = [];
  deleteNotices();
  const result: any = tournamentEngine.setMatchUpStatus({
    matchUpId: mainMatchUp(roundNumber, roundPosition).matchUpId,
    propagateExitStatus,
    outcome,
    drawId,
  });
  expectClean();
  return result;
}

function refused(propagateExitStatus: boolean, position: number[], outcome: any, code: string) {
  const before = JSON.stringify(tournamentEngine.getTournament().tournamentRecord);
  const result = call(propagateExitStatus, position, outcome);
  expect(result.error?.code).toEqual(code);
  expect(JSON.stringify(tournamentEngine.getTournament().tournamentRecord)).toEqual(before);
  expect(notices).toEqual([]);
}

/** `Main|1|4` decided, a recorded exit entered against its winner, then `Main|1|3`'s winner arriving to take it */
function recordBeforeArrival(propagateExitStatus: boolean, exitStatus: string, arrival: any) {
  expect(call(propagateExitStatus, [1, 4], { winningSide: 2 }).success).toEqual(true);
  expect(call(propagateExitStatus, [2, 2], { matchUpStatus: exitStatus, winningSide: 1 }).success).toEqual(true);
  expect(outcomeOf(2, 2)).toEqual({ matchUpStatus: exitStatus, winningSide: undefined });
  expect(call(propagateExitStatus, [1, 3], arrival).success).toEqual(true);
  expect(outcomeOf(2, 2)).toEqual({ matchUpStatus: exitStatus, winningSide: 1 });
  expect(mainMatchUp(3, 1).drawPositions.filter(Boolean)).toEqual([mainMatchUp(1, 3).drawPositions[0]]);
}

/** the same result, the exit entered once both opponents stand there */
function recordAfterArrival(propagateExitStatus: boolean, exitStatus: string, arrival: any) {
  expect(call(propagateExitStatus, [1, 4], { winningSide: 2 }).success).toEqual(true);
  expect(call(propagateExitStatus, [1, 3], arrival).success).toEqual(true);
  expect(call(propagateExitStatus, [2, 2], { matchUpStatus: exitStatus, winningSide: 1 }).success).toEqual(true);
}

const scenarios = [SINGLE_ELIMINATION, FEED_IN_CHAMPIONSHIP, FIRST_MATCH_LOSER_CONSOLATION, CURTIS_CONSOLATION]
  .flatMap((drawType) => [WALKOVER, DEFAULTED].map((exitStatus) => ({ drawType, exitStatus })))
  .flatMap((scenario) => [false, true].map((propagateExitStatus) => ({ ...scenario, propagateExitStatus })))
  // the opponent arrives by a played win, or by an exit of their own opponent's
  .flatMap((scenario) => [PLAYED, BY_WALKOVER, BY_DEFAULT].map((arrival) => ({ ...scenario, arrival })))
  .map((scenario) => ({ ...scenario, drawSize: scenario.drawType === CURTIS_CONSOLATION ? 16 : 8 }));

it.each(scenarios)(
  "the walked-over participant's source keeps its winner: $drawType $exitStatus propagate=$propagateExitStatus arrival=$arrival.matchUpStatus",
  (scenario) => {
    for (const record of [recordBeforeArrival, recordAfterArrival]) {
      const propagate = generate(scenario);
      record(propagate, scenario.exitStatus, scenario.arrival);
      refused(propagate, [1, 4], { winningSide: 1 }, CANNOT_CHANGE_WINNING_SIDE.code);
    }
  },
);

// An exit arrival that carries its loser into a consolation `Main|1|4`'s loser also feeds is awarded there to that
// loser, so `Main|1|4` is not clearable on that account alone (`ERR_PROPAGATED_EXITS_DOWNSTREAM`, row 10)
const clearable = scenarios.filter(
  ({ drawType, propagateExitStatus, arrival }) =>
    drawType === SINGLE_ELIMINATION || !propagateExitStatus || arrival === PLAYED,
);

it.each(clearable)(
  "the walked-over participant's source is not cleared under it: $drawType $exitStatus propagate=$propagateExitStatus arrival=$arrival.matchUpStatus",
  (scenario) => {
    for (const record of [recordBeforeArrival, recordAfterArrival]) {
      const propagate = generate(scenario);
      record(propagate, scenario.exitStatus, scenario.arrival);
      refused(propagate, [1, 4], CLEAR, INCOMPATIBLE_MATCHUP_STATUS.code);

      // the exit cleared first, its winner leaves the next round; then its loser's source clears too
      expect(call(propagate, [2, 2], CLEAR).success).toEqual(true);
      expect(outcomeOf(2, 2)).toEqual({ matchUpStatus: TO_BE_PLAYED, winningSide: undefined });
      expect(mainMatchUp(3, 1).drawPositions?.filter(Boolean) ?? []).toEqual([]);
      expect(call(propagate, [1, 4], CLEAR).success).toEqual(true);
    }
  },
);

it.each(scenarios)(
  "the award's winner keeps their source too: $drawType $exitStatus propagate=$propagateExitStatus arrival=$arrival.matchUpStatus",
  (scenario) => {
    for (const record of [recordBeforeArrival, recordAfterArrival]) {
      const propagate = generate(scenario);
      record(propagate, scenario.exitStatus, scenario.arrival);
      refused(propagate, [1, 3], { winningSide: 2 }, CANNOT_CHANGE_WINNING_SIDE.code);
      refused(propagate, [1, 3], CLEAR, INCOMPATIBLE_MATCHUP_STATUS.code);
    }
  },
);
