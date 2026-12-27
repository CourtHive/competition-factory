import { generateOutcomeFromScoreString } from '@Scoring/parse/outcomeFromScoreString';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { findTarget } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { frozenInstant, snapshot, stored } from './clearRecord';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

import { DEFAULTED, RETIRED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS, FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_PROGRESSION, POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { CANNOT_CHANGE_OUTCOME } from '@Constants/errorConditionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const drawId = 'd';
afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

// 931198/5. The walkovers meet. After one becomes a played win, the
// other still owns the award until its source is changed to a retirement.
it.each([false, true])(
  'unscored retirement with propagation omitted, retirements treated as exits %s',
  (propagateRetirementAsExit) => {
    setClock(frozenInstant);
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 8, participantsCount: 8 }],
      policyDefinitions: { [POLICY_TYPE_SCORING]: { propagateRetirementAsExit } },
      nonRandom: 931199,
      setState: true,
    });
    const first = (structureName: string, roundPosition: number) =>
      findTarget({ structureName, roundNumber: 1, roundPosition });
    const source = first('Main', 3);
    const other = first('Main', 4);
    const receiver = first('Consolation', 2);
    const enter = (matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus?: boolean) =>
      engine.setMatchUpStatus({
        policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } },
        ...(propagateExitStatus === undefined ? {} : { propagateExitStatus }),
        matchUpId,
        outcome,
        drawId,
      });
    const retired = { matchUpStatus: RETIRED, winningSide: 2 } as const;
    const exit = { matchUpStatus: WALKOVER, winningSide: 2 } as const;
    const start = structuredClone(storedRecord());
    expect(enter(other, { winningSide: 2 }).success).toBe(true);
    expect(enter(source, retired).success).toBe(true);
    const fresh = snapshot().record;
    expect(engine.setState(start, false).success).toBe(true);

    expect(enter(source, exit, true).success).toBe(true);
    expect(enter(other, exit, true).success).toBe(true);
    expect(enter(receiver, { matchUpStatus: WALKOVER, winningSide: 1 }, false).error).toEqual(CANNOT_CHANGE_OUTCOME);
    expect(
      enter(receiver, { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true }, false).error,
    ).toEqual(CANNOT_CHANGE_OUTCOME);
    expect(enter(other, { winningSide: 2 }).success).toBe(true);
    expect(stored(receiver)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    expect(enter(source, retired).success).toBe(true);
    expect(recorder).not.toHaveBeenCalled();
    expect(stored(receiver)).toMatchObject({ matchUpStatus: TO_BE_PLAYED, drawPositions: [5, 6] });
    expect(stored(receiver).winningSide).toBeUndefined();
    expect(stored(receiver).sideExitProvenance).toBeUndefined();
    expect(snapshot().record).toStrictEqual(fresh);
  },
);

const changes = ([WALKOVER, DEFAULTED] as const).flatMap((previous) =>
  [true, false].flatMap((propagate) =>
    [false, true].flatMap((retire) =>
      (retire ? [false, true] : [false]).map((propagateRetirementAsExit) => ({
        previous,
        propagate,
        retire,
        propagateRetirementAsExit,
      })),
    ),
  ),
);

it.each(changes)(
  'changes a direct $previous carry, propagate $propagate, retired $retire, retirement policy $propagateRetirementAsExit',
  ({ previous, propagate, retire, propagateRetirementAsExit }) => {
    setClock(frozenInstant);
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawType: COMPASS, drawSize: 16 }],
      policyDefinitions: { [POLICY_TYPE_SCORING]: { propagateRetirementAsExit } },
      nonRandom: 1,
      setState: true,
    });
    const first = (structureName: string) => findTarget({ structureName, roundNumber: 1, roundPosition: 1 });
    const source = first('East');
    const receiver = first('West');
    const enter = (outcome: MatchUpOutcome, propagateExitStatus: boolean) => {
      const result = engine.setMatchUpStatus({ drawId, matchUpId: source, outcome, propagateExitStatus });
      expect(result.success).toBe(true);
    };
    const label = previous === DEFAULTED ? WALKOVER : DEFAULTED;
    const next: MatchUpOutcome = retire
      ? {
          ...generateOutcomeFromScoreString({ scoreString: '6-1 2-1', winningSide: 1 }).outcome,
          matchUpStatus: RETIRED,
        }
      : { matchUpStatus: label, winningSide: 1 };
    const start = structuredClone(storedRecord());
    enter(next, propagate);
    const fresh = snapshot().record;
    expect(engine.setState(start, false).success).toBe(true);
    enter({ matchUpStatus: previous, winningSide: 1 }, true);
    expect(stored(receiver).matchUpStatus).toBe(previous);
    const changed = new Set<string>();
    deleteNotices();
    setSubscriptions({
      subscriptions: {
        [MODIFY_MATCHUP]: (payloads: { matchUp: { matchUpId: string } }[]) =>
          payloads.forEach(({ matchUp }) => changed.add(matchUp.matchUpId)),
      },
    });
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    enter(next, propagate);
    expect(recorder.mock.calls).toHaveLength(0);
    const retirement = propagateRetirementAsExit ? WALKOVER : TO_BE_PLAYED;
    const carried = retire ? retirement : label;
    expect(stored(receiver).matchUpStatus).toBe(propagate ? carried : TO_BE_PLAYED);
    expect(changed.has(source)).toBe(true);
    expect(changed.has(receiver)).toBe(true);
    expect(snapshot().record).toStrictEqual(fresh);
  },
);
