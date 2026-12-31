import { expectRestored, frozenInstant, snapshot, stored } from '@Tests/mutations/outcome/clearRecord';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { aggregate, drawId, manualScoring, partial, start, teams, walkover } from './teamOfferWalk';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import {
  ABANDONED,
  CANCELLED,
  DEFAULTED,
  DOUBLE_WALKOVER,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import {
  INCOMPATIBLE_MATCHUP_STATUS,
  MISSING_ASSIGNMENTS,
  RESULTS_DOWNSTREAM,
} from '@Constants/errorConditionConstants';
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(frozenInstant));
});
afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  vi.useRealTimers();
});

const clear: MatchUpOutcome = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true };
type Match = { matchUpId: string };
const call = ({ matchUpId }: Match, outcome: MatchUpOutcome) =>
  engine.setMatchUpStatus({ drawId, matchUpId, outcome: structuredClone(outcome) });
function enter(target: Match, outcome: MatchUpOutcome) {
  const listener = vi.fn();
  deleteNotices();
  setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: listener } });
  const result = call(target, outcome);
  setSubscriptions({ subscriptions: {} });
  expect(result.success, JSON.stringify(result)).toBe(true);
  expect(result.stack).toContain('setMatchUpStatus');
  const ids = listener.mock.calls.flatMap(([batch]) => batch).map(({ matchUp }) => matchUp.matchUpId);
  expect(ids).toContain(target.matchUpId);
}
function refused(target: Match, outcome: MatchUpOutcome, code: string) {
  const before = structuredClone(storedRecord());
  const listener = vi.fn();
  deleteNotices();
  setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: listener } });
  const result = call(target, outcome);
  setSubscriptions({ subscriptions: {} });
  expect(result.error?.code).toBe(code);
  expect(storedRecord()).toStrictEqual(before);
  expect(listener).not.toHaveBeenCalled();
  return result;
}
const modes = ['automatic', 'manual', 'manual winner'];
const outcomes: MatchUpOutcome[] = [
  { matchUpStatus: ABANDONED },
  { matchUpStatus: CANCELLED },
  walkover,
  { matchUpStatus: DEFAULTED, winningSide: 2 },
];
for (const mode of modes)
  for (const required of [false, true]) {
    it.each(outcomes)(
      'enters and clears $matchUpStatus without players, ' + mode + ', players required ' + required,
      (outcome) => {
        const first = start(SINGLE_ELIMINATION, { manual: mode !== 'automatic', carry: false });
        expect(
          engine.attachPolicies({
            allowReplacement: true,
            policyDefinitions: { scoring: { requireParticipantsForScoring: required } },
          }).success,
        ).toBe(true);
        if (mode === 'manual winner') enter(first, walkover);
        const line = defined(first.tieMatchUps?.[0]);
        const before = snapshot();
        const stamp = stored(line.matchUpId).updatedAt;
        enter(line, outcome);
        expect(stored(line.matchUpId)).toMatchObject(outcome);
        expect(stored(line.matchUpId)).not.toHaveProperty('score');
        if (mode === 'manual winner') expect(stored(first.matchUpId)).toMatchObject(walkover);
        enter(line, clear);
        expect(stored(line.matchUpId).updatedAt).toBeDefined();
        expect(stored(line.matchUpId).updatedAt).not.toEqual(stamp);
        expectRestored(before);
      },
    );
  }

for (const matchUpStatus of [ABANDONED, CANCELLED] as const)
  for (const total of [true, false]) {
    it('calls a line off when the team gains or loses a decision, ' + matchUpStatus + ', aggregate ' + total, () => {
      const first = start(SINGLE_ELIMINATION, { carry: false, ...(total && { format: aggregate }) });
      partial(first);
      const [a, b, c] = defined(first.tieMatchUps);
      enter(a, walkover);
      enter(b, walkover);
      expect(stored(first.matchUpId).winningSide).toBe(total ? undefined : 1);
      enter(total ? c : a, { matchUpStatus });
      expect(stored(first.matchUpId).winningSide).toBe(total ? 1 : undefined);
      const corrected = snapshot().record;
      const fresh = start(SINGLE_ELIMINATION, { carry: false, ...(total && { format: aggregate }) });
      partial(fresh);
      const [x, y, z] = defined(fresh.tieMatchUps);
      if (total) enter(x, walkover);
      enter(total ? z : x, { matchUpStatus });
      enter(y, walkover);
      expect(corrected).toStrictEqual(snapshot().record);
    });
  }

it('still requires a player for a played line in manual scoring', () => {
  const team = start(SINGLE_ELIMINATION, { manual: true });
  const line = defined(team.tieMatchUps?.[0]);
  const result = refused(line, { winningSide: 1 }, MISSING_ASSIGNMENTS.code);
  expect(result.stack).toEqual([
    'attemptToModifyScore',
    'noDownStreamDependencies',
    'setMatchUpStatus',
    'setMatchUpStatus',
  ]);
});

for (const matchUpStatus of [CANCELLED, ABANDONED] as const) {
  for (const manual of [false, true])
    it.each([false, true])(
      'preserves the existing feeder rules for ' + matchUpStatus + ', manual ' + manual + ', player named %s',
      (named) => {
        const first = start(SINGLE_ELIMINATION, { carry: false });
        const second = defined(teams().find((m) => m.roundNumber === 1 && m.roundPosition === 2));
        const final = defined(teams().find((m) => m.roundNumber === 2));
        if (manual) manualScoring(final);
        if (named) partial(first);
        enter(first, walkover);
        enter(second, walkover);
        const line = defined(final.tieMatchUps?.[0]);
        enter(line, { matchUpStatus });
        const before = structuredClone(storedRecord());
        const seated = defined(teams().find((m) => m.matchUpId === final.matchUpId));
        expect(seated.tieMatchUps?.[0].sides?.some((s) => s.participantId) ?? false).toBe(named);
        const reset = () => expect(engine.setState(structuredClone(before)).success).toBe(true);
        for (const feeder of [first, second]) {
          reset();
          if (matchUpStatus === ABANDONED)
            refused(
              feeder,
              { matchUpStatus: DOUBLE_WALKOVER },
              manual ? RESULTS_DOWNSTREAM.code : INCOMPATIBLE_MATCHUP_STATUS.code,
            );
          else {
            enter(feeder, { matchUpStatus: DOUBLE_WALKOVER });
            expect(stored(line.matchUpId).matchUpStatus).toBe(TO_BE_PLAYED);
          }
          reset();
          if (named && matchUpStatus === ABANDONED) refused(feeder, clear, RESULTS_DOWNSTREAM.code);
          else {
            enter(feeder, clear);
            expect(stored(line.matchUpId).matchUpStatus).toBe(TO_BE_PLAYED);
          }
        }
      },
    );
  it.each([true, false])(
    'changing the feeder takes back a line marked ' + matchUpStatus + ' without players, manual %s',
    (manual) => {
      const begin = () => {
        const first = start(SINGLE_ELIMINATION, { carry: false });
        const second = defined(teams().find((m) => m.roundNumber === 1 && m.roundPosition === 2));
        const final = defined(teams().find((m) => m.roundNumber === 2));
        if (manual) manualScoring(final);
        enter(second, walkover);
        return { first, final };
      };
      const { first, final } = begin();
      enter(first, walkover);
      const line = defined(final.tieMatchUps?.[0]);
      enter(line, { matchUpStatus });
      const standing = structuredClone(storedRecord());
      enter(first, clear);
      const cleared = snapshot().record;
      begin();
      expect(cleared).toStrictEqual(snapshot().record);
      expect(engine.setState(standing).success).toBe(true);
      const replacement = { matchUpStatus: WALKOVER, winningSide: 2 } as const;
      enter(first, replacement);
      expect(stored(line.matchUpId).matchUpStatus).toBe(TO_BE_PLAYED);
      const after = snapshot().record;
      enter(begin().first, replacement);
      expect(after).toStrictEqual(snapshot().record);
    },
  );
}
