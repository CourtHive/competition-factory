import {
  at,
  drawId,
  enter,
  generateTeams,
  lines,
  played,
  standing,
  win,
  winnerGoesTo,
} from './ruleExamples/standingDraw';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, expect, it, vi } from 'vitest';
import { snapshot, stored } from './clearRecord';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import { CLEAR as clear } from './ruleExamples/teamFreshDraw';

// constants and types
import { COMPLETED, IN_PROGRESS, RETIRED, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

const partial: MatchUpOutcome = {
  matchUpStatus: IN_PROGRESS,
  score: { sets: [{ setNumber: 1, side1Score: 1, side2Score: 3 }] },
};
const retired: MatchUpOutcome = { matchUpStatus: RETIRED, winningSide: 2 };
const calls: [string, MatchUpOutcome, number, boolean, boolean][] = [
  ['first retirement', retired, 0, false, false],
  ['unfinished score', partial, 0, false, false],
  ['clear of an empty line', clear, 0, false, false],
  ['clear of a retirement', clear, 2, false, false],
  ['second win without a team result', played(2), 2, false, false],
  ['first win under a hand result', played(2), 0, true, false],
  ['second win for the hand winner', played(1), 1, true, true],
  ['second win for the other team', played(2), 2, true, true],
  ['first win with the next match played', played(2), 0, true, true],
  ['clear under a hand result', clear, 2, true, true],
];

it.each(calls)(
  'keeps manual scoring when enableAutoCalc accompanies a line call: %s',
  (_name, outcome, prior, manual, held) => {
    function play(enable: boolean) {
      setSubscriptions({ subscriptions: {} });
      setClock('2026-10-25T00:01:00.000Z');
      generateTeams({ drawSize: 8, participantsCount: 8 });
      const dual = at('Main', 1);
      const next = winnerGoesTo(dual);
      const hand = { disableAutoCalc: true };
      const result = { matchUpStatus: COMPLETED, winningSide: 1 };
      if (manual) enter(dual, result, hand);
      else expect(engine.disableTieAutoCalc({ drawId, matchUpId: dual.matchUpId }).success).toBe(true);
      if (held) {
        win(at('Main', 1, 2), 1);
        enter(next, result, hand);
      }
      const [first, second] = lines(dual);
      const clearing = outcome.matchUpStatus === TO_BE_PLAYED;
      const line = clearing ? first : second;
      const fresh = standing();
      if (prior) enter(first, clearing ? retired : played(prior));
      const before = snapshot().record;
      const onward = structuredClone(stored(next.matchUpId));
      const prepared = structuredClone(storedRecord());
      const params = {
        drawId,
        matchUpId: line.matchUpId,
        outcome: structuredClone(outcome),
        ...(enable && { enableAutoCalc: true }),
      };
      const rec = vi.spyOn(recording, 'recordWholeCall').mockClear();
      const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
      const call = playCall({ prepared, params });
      expect(call.result.success).toBe(true);
      assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
      expect.soft(rec.mock.calls).toHaveLength(0);
      expect.soft(old.mock.calls).toHaveLength(0);
      expect.soft(call.v1Writes).toBe(0);
      expect(stored(line.matchUpId).matchUpStatus).toBe(outcome.matchUpStatus ?? COMPLETED);
      const team = stored(dual.matchUpId);
      expect(team.disableAutoCalc).toBe(true);
      expect(team.winningSide).toBe(manual ? 1 : undefined);
      expect(team.matchUpStatus).toBe(manual ? COMPLETED : TO_BE_PLAYED);
      expect(stored(next.matchUpId)).toStrictEqual(onward);
      if (clearing) expect(standing()).toStrictEqual(fresh);
      return { before, reply: call.result, record: snapshot().record, display: standing() };
    }
    const fresh = play(false);
    expect(play(true)).toStrictEqual(fresh);
  },
);
