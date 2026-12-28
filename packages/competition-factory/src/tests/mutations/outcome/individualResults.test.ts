import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import { clear, draw, drawId, frozenInstant, stored } from './clearRecord';

// constants and types
import { CANNOT_CHANGE_WINNING_SIDE, RESULTS_DOWNSTREAM } from '@Constants/errorConditionConstants';
import { POLICY_TYPE_PROGRESSION, POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import {
  BYE,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import { MODIFY_DRAW_DEFINITION, MODIFY_MATCHUP } from '@Constants/topicConstants';
import {
  COMPASS,
  DOUBLE_ELIMINATION,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FEED_IN_CHAMPIONSHIP,
} from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import type { MatchUp } from '@Types/tournamentTypes';
import { DOUBLES, SINGLES } from '@Constants/eventConstants';

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  setClock();
});

const won = (winningSide: number) => ({ winningSide });
const walkover: MatchUpOutcome = { winningSide: 1, matchUpStatus: WALKOVER };
const both: MatchUpOutcome = { matchUpStatus: DOUBLE_WALKOVER };

function enter(
  structure: number,
  round: number,
  position: number,
  outcome: MatchUpOutcome,
  doubleExitPropagateBye = true,
  disableScoreValidation = false,
) {
  const matchUpId = matchUpsOf(draw().structures![structure])!.find(
    (m) => m.roundNumber === round && m.roundPosition === position,
  )!.matchUpId;
  const { stack, ...result } = engine.setMatchUpStatus({
    policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye } },
    disableScoreValidation,
    drawId,
    matchUpId,
    outcome,
    propagateExitStatus: true,
  });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
  return { matchUpId, result };
}

function state() {
  return structuredClone(
    draw().structures!.map((structure) => ({
      positions: positionAssignmentsOf(structure),
      matches: matchUpsOf(structure)!.map(({ updatedAt, schedule, ...rest }) => rest),
    })),
  );
}

function watchChanges() {
  const before = state();
  const changed = new Set<string>();
  let announced = false;
  deleteNotices();
  setSubscriptions({
    subscriptions: {
      [MODIFY_MATCHUP]: (batch: { matchUp: MatchUp }[]) =>
        batch.forEach(({ matchUp }) => changed.add(matchUp.matchUpId)),
      [MODIFY_DRAW_DEFINITION]: () => {
        announced = true;
      },
    },
  });
  return (standing: ReturnType<typeof state>) => {
    expect(state()).toStrictEqual(standing);
    expect(announced).toBe(true);
    standing.forEach(({ matches }, i) =>
      matches.forEach((match, j) => {
        if (match.matchUpStatus !== before[i].matches[j].matchUpStatus)
          expect(changed.has(match.matchUpId), match.matchUpId).toBe(true);
      }),
    );
  };
}

it.each([SINGLES, DOUBLES])('a %s correction withdraws the lone finalist before both paths close', (eventType) => {
  setClock(frozenInstant);
  const drawProfiles = [{ eventType, drawId, drawSize: 8, drawType: DOUBLE_ELIMINATION }];
  expect(mocks.generateTournamentRecord({ drawProfiles, setState: true, nonRandom: 400103 }).success).toBe(true);
  engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
  const start = structuredClone(storedRecord());
  function firstRounds() {
    enter(0, 1, 2, won(2));
    enter(0, 1, 1, walkover);
    enter(0, 1, 4, won(2));
    enter(0, 1, 3, both);
    enter(0, 2, 1, walkover);
  }
  const finish = () => enter(1, 3, 1, { matchUpStatus: DOUBLE_DEFAULT });
  firstRounds();
  enter(0, 3, 1, both);
  const fresh = finish();
  const standing = state();
  expect(standing[2].matches[0].matchUpStatus).toBe(BYE);
  expect(engine.setState(structuredClone(start)).success).toBe(true);
  firstRounds();
  finish();
  enter(0, 3, 1, both);
  expect(state()).toStrictEqual(standing);
  expect(engine.setState(start).success).toBe(true);
  firstRounds();
  enter(1, 3, 1, walkover);
  enter(0, 3, 1, both);
  const check = watchChanges();
  const corrected = finish();
  expect(corrected).toStrictEqual(fresh);
  expect(stored(corrected.matchUpId)).not.toHaveProperty('score');
  check(standing);
});

it.each([SINGLES, DOUBLES])('clearing a %s double exit leaves the opposite carried loss pending', (eventType) => {
  setClock(frozenInstant);
  const drawProfiles = [{ eventType, drawId, drawSize: 16, drawType: COMPASS }];
  expect(mocks.generateTournamentRecord({ drawProfiles, setState: true, nonRandom: 400103 }).success).toBe(true);
  const start = structuredClone(storedRecord());
  const bothDefault = () => enter(0, 1, 6, { matchUpStatus: DOUBLE_DEFAULT }, false);
  enter(0, 1, 5, walkover, false);
  const fresh = state();
  expect(engine.setState(structuredClone(start)).success).toBe(true);
  const played = mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 2 }).outcome;
  // The points stand when a played result becomes a double default.
  // A complete score can accompany that default only as retained points.
  enter(0, 1, 6, { matchUpStatus: DOUBLE_DEFAULT, score: played.score }, false, true);
  const pending = state();
  enter(0, 1, 5, walkover, false);
  const met = state();

  expect(engine.setState(start).success).toBe(true);
  enter(0, 1, 6, played, false);
  const { matchUpId } = bothDefault();
  expect(state()).toStrictEqual(pending);
  enter(0, 1, 5, walkover, false);
  expect(state()).toStrictEqual(met);
  const check = watchChanges();
  const { stack, ...result } = engine.setMatchUpStatus({
    policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } },
    drawId,
    matchUpId,
    outcome: { matchUpStatus: TO_BE_PLAYED, score: { sets: [] } },
  });
  expect(result).toStrictEqual({ success: true });
  expect(stored(matchUpId)).not.toHaveProperty('score');
  check(fresh);
});

const changeCases = [MODIFIED_FEED_IN_CHAMPIONSHIP, FEED_IN_CHAMPIONSHIP_TO_SF, FEED_IN_CHAMPIONSHIP];
for (const drawType of changeCases) {
  it.each([SINGLES, DOUBLES])(
    'an entered final holds a %s walkover carried through a BYE in ' + drawType,
    (eventType) => {
      setClock(frozenInstant);
      const drawProfiles = [{ eventType, drawId, drawSize: 8, participantsCount: 5, drawType }];
      expect(mocks.generateTournamentRecord({ drawProfiles, setState: true, nonRandom: 268 }).success).toBe(true);
      const start = structuredClone(storedRecord());
      const source = matchUpsOf(draw().structures![0])!.find((m) => m.roundNumber === 1 && m.matchUpStatus !== BYE)!;
      const matchUpId = source.matchUpId;
      const outcome = mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 2 }).outcome;
      const change = () =>
        engine.setMatchUpStatus({
          drawId,
          matchUpId,
          outcome,
          propagateExitStatus: true,
          allowChangePropagation: true,
        });
      function semifinals() {
        enter(0, 2, 1, won(1));
        enter(0, 2, 2, won(1));
      }
      const { stack: freshStack, ...fresh } = change();
      expect(fresh.success).toBe(true);
      semifinals();
      const standing = state();

      expect(engine.setState(start).success).toBe(true);
      enter(0, 1, source.roundPosition!, walkover);
      semifinals();
      const { matchUpId: blockingMatchUpId } = enter(1, 3, 1, walkover);
      const before = structuredClone(storedRecord());
      const notices: unknown[] = [];
      deleteNotices();
      setSubscriptions({
        subscriptions: {
          [MODIFY_MATCHUP]: (batch: unknown[]) => notices.push(...batch),
          [MODIFY_DRAW_DEFINITION]: (batch: unknown[]) => notices.push(...batch),
        },
      });
      expect(change()).toMatchObject({
        error: CANNOT_CHANGE_WINNING_SIDE,
        context: { winningSide: 2, blockingMatchUpId },
      });
      expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome: clear }).error).toStrictEqual(RESULTS_DOWNSTREAM);
      expect(storedRecord()).toStrictEqual(before);
      expect(notices).toStrictEqual([]);

      setSubscriptions({ subscriptions: {} });
      expect(engine.setMatchUpStatus({ drawId, matchUpId: blockingMatchUpId, outcome: clear }).success).toBe(true);
      const check = watchChanges();
      const { stack, ...corrected } = change();
      // A first direction returns the placement context. A swap
      // exchanges the players in place and returns only success.
      expect(fresh).toStrictEqual({ success: true, context: {} });
      expect(corrected).toStrictEqual({ success: true });
      check(standing);
    },
  );
}

it.each([SINGLES, DOUBLES])('a %s retirement supplied alone keeps the winner and points', (eventType) => {
  setClock(frozenInstant);
  expect(
    mocks.generateTournamentRecord({
      drawProfiles: [{ eventType, drawId, drawSize: 4 }],
      setState: true,
      nonRandom: 401940,
    }).success,
  ).toBe(true);
  const start = structuredClone(storedRecord());
  const matchUpId = matchUpsOf(draw().structures![0])!.find((m) => m.roundNumber === 1)!.matchUpId;
  const { score } = mocks.generateOutcomeFromScoreString({ scoreString: '6-3 6-3', winningSide: 1 }).outcome;
  const play = (outcome: MatchUpOutcome) => {
    const { stack, ...result } = engine.setMatchUpStatus({ drawId, matchUpId, outcome });
    expect(result.success, JSON.stringify(result.error)).toBe(true);
    return result;
  };
  const fresh = play({ matchUpStatus: RETIRED, winningSide: 1, score: structuredClone(score) });
  const expected = state();
  expect(engine.setState(start).success).toBe(true);
  play({ winningSide: 1, score });
  const check = watchChanges();
  const record = vi.spyOn(recording, 'recordWholeCall');
  const result = play({ matchUpStatus: RETIRED });
  expect(fresh).toStrictEqual({ success: true, context: {} });
  expect(result).toStrictEqual({ success: true });
  check(expected);
  expect(record).not.toHaveBeenCalled();
});
