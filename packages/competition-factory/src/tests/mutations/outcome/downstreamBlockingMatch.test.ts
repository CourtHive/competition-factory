import {
  at,
  clear,
  drawId,
  enter,
  generate,
  generateTeams,
  lines,
  loserGoesTo,
  matches,
  played,
  players,
  win,
  winnerGoesTo,
} from './ruleExamples/standingDraw';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { TOPICS } from '@Tests/testHarness/outcome/directionFixtures';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import { afterEach, expect, it } from 'vitest';

// constants and types
import {
  CANNOT_CHANGE_WINNING_SIDE,
  INCOMPATIBLE_MATCHUP_STATUS,
  RESULTS_DOWNSTREAM,
} from '@Constants/errorConditionConstants';
import { COMPLETED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS, FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { DOUBLES, SINGLES } from '@Constants/eventConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  setClock();
  engine.reset();
});

// Every refusal starts with the same record. Even a notice which would
// leave the caller's cache unchanged is observable.
function rejected(matchUpId: string, params: object) {
  const prepared = structuredClone(storedRecord());
  const { result, notices } = playCall({ prepared, params: { drawId, matchUpId, ...params } });
  expect(notices).toStrictEqual([]);
  expect(storedRecord()).toStrictEqual(prepared);
  return result;
}

function checkFeeder(matchUpId: string, blockingMatchUpId: string, change: object) {
  expect(rejected(matchUpId, { outcome: clear })).toStrictEqual({
    error: RESULTS_DOWNSTREAM,
    context: { blockingMatchUpId },
  });
  const refused = rejected(matchUpId, { outcome: change });
  expect(refused.error).toStrictEqual(CANNOT_CHANGE_WINNING_SIDE);
  expect(refused.context).toMatchObject({ winningSide: 1, matchUp: { matchUpId } });
  expect.soft(refused.context).toHaveProperty('blockingMatchUpId', blockingMatchUpId);
  for (const matchUpStatus of [DOUBLE_WALKOVER, DOUBLE_DEFAULT]) {
    const response = rejected(matchUpId, { outcome: { matchUpStatus } });
    expect.soft(response).toStrictEqual({
      error: INCOMPATIBLE_MATCHUP_STATUS,
      activeDownstream: true,
      winningSide: undefined,
      context: { blockingMatchUpId },
    });
  }
}

it.each([SINGLES, DOUBLES])('names the award made to the empty consolation side in %s', (eventType) => {
  setClock('2026-10-25T00:01:00.000Z');
  generate({ drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 8, eventType });
  const feeder = at('Main', 1);
  enter(feeder, { matchUpStatus: WALKOVER, winningSide: 2 }, { propagateExitStatus: false });
  const receiver = loserGoesTo(feeder);
  const winningSide = 1 + players(receiver).findIndex((id) => !id);
  enter(receiver, { matchUpStatus: WALKOVER, winningSide }, { propagateExitStatus: true });
  checkFeeder(feeder.matchUpId, receiver.matchUpId, played(1));
});

const byHand = (winningSide: number) => ({
  matchUpStatus: COMPLETED,
  winningSide,
  score: {
    sets: [{ setNumber: 1, winningSide, side1Score: winningSide === 1 ? 2 : 0, side2Score: winningSide === 2 ? 2 : 0 }],
    scoreStringSide1: winningSide === 1 ? '2-0' : '0-2',
    scoreStringSide2: winningSide === 1 ? '0-2' : '2-0',
  },
});
it.each(['line', 'manual'])('names the downstream dual when a %s decision would change', (mode) => {
  setClock('2026-10-25T00:01:00.000Z');
  generateTeams({ drawSize: 4 });
  const source = at('Main', 1);
  if (mode === 'line') win(source, 2);
  else enter(source, byHand(2), { disableAutoCalc: true });
  win(at('Main', 1, 2), 1);
  const target = winnerGoesTo(source);
  win(target, 1);
  const blockingMatchUpId = target.matchUpId;
  checkFeeder(source.matchUpId, blockingMatchUpId, byHand(1));
  const line = mode === 'line';
  const matchUpId = line ? defined(lines(source)[0]).matchUpId : source.matchUpId;
  const result = rejected(matchUpId, line ? { outcome: played(1) } : { enableAutoCalc: true });
  expect(result.error).toStrictEqual(CANNOT_CHANGE_WINNING_SIDE);
  expect(result.context).toMatchObject({ blockingMatchUpId, matchUp: { matchUpId } });
  if (line) {
    expect(result.context).toHaveProperty('winningSide', 1);
    expect(result.info).toContain("the line would take away its dual's winner");
  } else expect(result.context).not.toHaveProperty('winningSide');
});

it.each([FIRST_MATCH_LOSER_CONSOLATION, COMPASS])(
  '%s reset and clear name the entered double walkover before the result on the loser path',
  (drawType) => {
    setClock('2026-10-25T00:01:00.000Z');
    generateTeams({ drawSize: 8, drawType });
    const first = defined(
      matches().find(
        (m) =>
          m.roundNumber === 1 && m.roundPosition === 1 && m.loserMatchUpId && players(m).filter(Boolean).length === 2,
      ),
    );
    const second = defined(
      matches().find(
        (m) =>
          m.matchUpId !== first.matchUpId &&
          m.winnerMatchUpId === first.winnerMatchUpId &&
          m.loserMatchUpId === first.loserMatchUpId,
      ),
    );
    win(first, 1);
    win(second, 1);
    const winner = winnerGoesTo(first);
    enter(winner, { matchUpStatus: DOUBLE_WALKOVER });
    enter(loserGoesTo(first), byHand(1), { disableAutoCalc: true });

    const matchUpId = first.matchUpId;
    const context = { blockingMatchUpId: winner.matchUpId };
    expect(rejected(matchUpId, { outcome: clear })).toStrictEqual({ error: RESULTS_DOWNSTREAM, context });
    const before = structuredClone(storedRecord());
    const notices: string[] = [];
    deleteNotices();
    setSubscriptions({ subscriptions: Object.fromEntries(TOPICS.map((topic) => [topic, () => notices.push(topic)])) });
    const reset = engine.resetScorecard({ drawId, matchUpId });
    expect(reset.error).toStrictEqual(CANNOT_CHANGE_WINNING_SIDE);
    expect(reset.context).toStrictEqual(context);
    expect(storedRecord()).toStrictEqual(before);
    expect(notices).toStrictEqual([]);
  },
);
