import {
  at,
  clear,
  drawId,
  enter,
  generate,
  generateTeams,
  lines,
  matches,
  played,
  standing,
} from './ruleExamples/standingDraw';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { threeSingles } from './ruleExamples/teamFreshDraw';
import { afterEach, expect, it, vi } from 'vitest';
import { snapshot, stored } from './clearRecord';
import { defined } from '@Tests/helpers/defined';
import { isDeepStrictEqual } from 'node:util';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import {
  INCOMPATIBLE_MATCHUP_STATUS,
  INVALID_MATCHUP_STATUS,
  INVALID_MATCHUP_STATUS_BYE,
  MISSING_ASSIGNMENTS,
  RESULTS_DOWNSTREAM,
} from '@Constants/errorConditionConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';
import { DOUBLE_ELIMINATION, FEED_IN_CHAMPIONSHIP } from '@Constants/drawDefinitionConstants';
import { BYE, DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER } from '@Constants/matchUpStatusConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

const bye = { matchUpStatus: BYE };
const entered = {
  ...bye,
  score: { sets: [{ setNumber: 1, side1Score: 1, side2Score: 3 }], scoreStringSide1: '1-3', scoreStringSide2: '3-1' },
};
const refusal = { error: INVALID_MATCHUP_STATUS, context: { matchUpStatus: BYE } };

function open(eventType: string, participantsCount = 8) {
  setClock('2026-10-25T00:01:00.000Z');
  const format = eventType === TEAM ? { tieFormat: threeSingles } : {};
  generate({ drawType: FEED_IN_CHAMPIONSHIP, eventType, participantsCount, ...format });
  return at('Main', 1, 2);
}

function expectRefused(matchUpId: string, outcome: object, answer: object) {
  const prepared = structuredClone(storedRecord());
  const copy = vi.spyOn(recording, 'recordWholeCall');
  const old = vi.spyOn(writer, 'setMatchUpState');
  copy.mockClear();
  old.mockClear();
  const call = playCall({ prepared, params: { drawId, matchUpId, outcome } });
  expect.soft(call.result).toStrictEqual(answer);
  expect.soft(call.arrayStack).toBe(true);
  expect.soft(copy).not.toHaveBeenCalled();
  expect.soft(old).not.toHaveBeenCalled();
  expect.soft(call.notices.length).toBe(0);
  expect.soft(isDeepStrictEqual(storedRecord(), prepared)).toBe(true);
}

it.each(['first exit', 'second exit', 'derived line', 'open receiver', 'automatic tally'])(
  'checks whether a played line holds the team before refusing a submitted BYE (%s)',
  (target) => {
    setClock('2026-10-25T00:01:00.000Z');
    generateTeams({ drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 6 });
    enter(at('Main', 1, 2), { matchUpStatus: DEFAULTED, winningSide: 1 });
    enter(at('Main', 1, 3), { matchUpStatus: DOUBLE_WALKOVER });
    enter(at('Main', 2), { matchUpStatus: DOUBLE_DEFAULT });
    const { matchUpId: blockingMatchUpId } = at('Main', 4);
    if (target !== 'automatic tally') {
      expect(engine.disableTieAutoCalc({ drawId, matchUpId: blockingMatchUpId }).success).toBe(true);
    }
    if (target !== 'open receiver') enter(lines(at('Main', 4))[0], played(1));

    const derived = lines(at('Backdraw', 4))[0];
    expect(derived.matchUpStatus).toBe(BYE);
    // Nothing was played, or the team match itself has a tally and
    // would keep both teams. Only the submitted status is refused.
    if (target === 'open receiver' || target === 'automatic tally') {
      expectRefused(derived.matchUpId, bye, refusal);
      return;
    }
    const source = target === 'first exit' ? at('Main', 1, 3) : at('Main', 2);
    const line = target === 'derived line';
    const points = { ...bye, score: { sets: entered.score.sets } };
    expectRefused(line ? derived.matchUpId : source.matchUpId, line ? bye : points, {
      error: RESULTS_DOWNSTREAM,
      context: { blockingMatchUpId },
    });
  },
);

it.each([SINGLES, DOUBLES, TEAM])('%s cannot submit a BYE with points', (eventType) => {
  open(eventType);
  const fresh = { record: snapshot().record, standings: standing() };
  const match = open(eventType);
  expectRefused(match.matchUpId, entered, refusal);
  expect({ record: snapshot().record, standings: standing() }).toStrictEqual(fresh);
});

it('refuses the status alone on a line, including a second submission', () => {
  open(TEAM, 6);
  const fresh = { record: snapshot().record, standings: standing() };
  const line = lines(open(TEAM, 6))[1];
  expectRefused(line.matchUpId, bye, refusal);
  expectRefused(line.matchUpId, bye, refusal);
  expect({ record: snapshot().record, standings: standing() }).toStrictEqual(fresh);
});

it('leaves the assigned BYE in place when it is submitted as a line result or cleared', () => {
  open(TEAM, 6);
  const dual = defined(matches().find((m) => m.matchUpStatus === BYE && m.tieMatchUps?.length));
  const line = lines(dual)[0];
  expect(line.matchUpStatus).toBe(BYE);
  expectRefused(line.matchUpId, bye, refusal);
  enter(line, clear);
  expect(stored(dual.matchUpId).matchUpStatus).toBe(BYE);
});

it('preserves the earlier errors for a missing BYE assignment and an existing winner', () => {
  const match = open(SINGLES);
  expectRefused(match.matchUpId, bye, { error: INVALID_MATCHUP_STATUS_BYE, info: 'matchUp does not include BYE' });
  enter(match, played(1));
  expectRefused(match.matchUpId, bye, {
    error: INCOMPATIBLE_MATCHUP_STATUS,
    info: 'Cannot have Bye with winningSide',
    context: { matchUpStatus: BYE },
  });
});

it.each([
  [entered, undefined, true],
  [bye, undefined, false],
  [entered, false, false],
] as const)('checks assignments first only for points on a manual line (%#)', (outcome, disableAutoCalc, missing) => {
  generate(
    { drawSize: 4, eventType: TEAM, tieFormat: threeSingles },
    { scoring: { requireParticipantsForScoring: true } },
  );
  const dual = at('Main', 1);
  const { matchUpId } = lines(dual)[0];
  expect(engine.disableTieAutoCalc({ drawId, matchUpId: dual.matchUpId }).success).toBe(true);
  const before = structuredClone(storedRecord());
  const copy = vi.spyOn(recording, 'recordWholeCall');
  const old = vi.spyOn(writer, 'setMatchUpState');
  const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome, disableAutoCalc });
  const expected = missing
    ? {
        error: MISSING_ASSIGNMENTS,
        stack: ['attemptToModifyScore', 'noDownStreamDependencies', 'setMatchUpStatus', 'setMatchUpStatus'],
      }
    : { ...refusal, stack: ['setMatchUpStatus'] };
  expect.soft(result).toStrictEqual(expected);
  expect.soft(storedRecord()).toStrictEqual(before);
  expect.soft(copy).not.toHaveBeenCalled();
  expect.soft(old).not.toHaveBeenCalled();
});
