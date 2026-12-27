import { generateOutcomeFromScoreString } from '@Scoring/parse/outcomeFromScoreString';
import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { findTarget } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { draw, frozenInstant, snapshot, stored } from './clearRecord';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

import { BYE, COMPLETED, DEFAULTED, RETIRED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const drawId = 'd';
afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

function enter(
  matchUpId: string,
  outcome: MatchUpOutcome,
  propagateExitStatus: boolean,
  allowChangePropagation = false,
) {
  const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus, allowChangePropagation });
  expect(result.success).toBe(true);
}

const swaps = ([WALKOVER, DEFAULTED] as const).flatMap((status) =>
  [true, false].flatMap((unscored) =>
    [true, false].flatMap((propagate) =>
      (unscored ? [false] : [true, false]).map((propagateRetirementAsExit) => ({
        status,
        unscored,
        propagate,
        propagateRetirementAsExit,
      })),
    ),
  ),
);

it.each(swaps)(
  'rechecks the next loss after a $status swap, unscored $unscored, propagate $propagate, retirement policy $propagateRetirementAsExit',
  ({ status, unscored, propagate, propagateRetirementAsExit }) => {
    setClock(frozenInstant);
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 8 }],
      nonRandom: 1,
      policyDefinitions: { scoring: { propagateRetirementAsExit } },
      setState: true,
    });
    const main = (roundNumber: number, roundPosition: number) =>
      findTarget({ structureName: 'Main', roundNumber, roundPosition });
    const source = main(1, 4);
    const later = main(2, 2);
    const direct = findTarget({ structureName: 'Consolation', roundNumber: 1, roundPosition: 2 });
    const loserSeat = findTarget({ structureName: 'Consolation', roundNumber: 2, roundPosition: 2 });
    const played: MatchUpOutcome = { winningSide: 1, matchUpStatus: COMPLETED };
    const exit: MatchUpOutcome = { winningSide: 2, matchUpStatus: status };
    const retired: MatchUpOutcome = {
      ...generateOutcomeFromScoreString({ scoreString: '6-1 2-1', winningSide: 1 }).outcome,
      matchUpStatus: RETIRED,
    };
    const newResult = unscored ? exit : retired;
    enter(main(1, 3), played, false);
    const start = structuredClone(storedRecord());
    enter(source, newResult, propagate);
    enter(later, played, false);
    const fresh = snapshot().record;
    expect(engine.setState(start, false).success).toBe(true);
    enter(source, unscored ? played : exit, true);
    enter(later, played, false);
    const changed = new Set<string>();
    deleteNotices();
    setSubscriptions({
      subscriptions: {
        [MODIFY_MATCHUP]: (payloads: { matchUp: { matchUpId: string } }[]) =>
          payloads.forEach(({ matchUp }) => changed.add(matchUp.matchUpId)),
      },
    });
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    enter(source, newResult, propagate, true);
    expect(recorder).not.toHaveBeenCalled();
    expect(changed.has(source)).toBe(true);
    expect(changed.has(later)).toBe(true);
    expect(changed.has(loserSeat)).toBe(true);
    expect(stored(later).winningSide).toBe(1);
    const consolation = draw().structures?.find((s) => s.structureName === 'Consolation');
    const assignment = positionAssignmentsOf(consolation)?.find((s) => s.drawPosition === 2);
    if (unscored) {
      expect(assignment?.participantId).toBeTruthy();
      expect(assignment?.bye).toBeFalsy();
    } else {
      expect(assignment).toMatchObject({ bye: true, byeFromPropagation: true });
      expect(stored(loserSeat).matchUpStatus).toBe(BYE);
      if (!propagate) {
        expect(stored(direct).matchUpStatus).toBe(TO_BE_PLAYED);
        expect(changed.has(direct)).toBe(true);
        expect(stored(direct).winningSide).toBeUndefined();
        expect(stored(direct).sideExitProvenance).toBeUndefined();
      }
    }
    expect(snapshot().record).toStrictEqual(fresh);
  },
);
