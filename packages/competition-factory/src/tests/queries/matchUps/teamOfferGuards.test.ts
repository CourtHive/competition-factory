import {
  aggregate,
  drawId,
  drawMatches,
  individual,
  partial,
  start,
  step,
  submitOffers,
  teams,
  walkover,
  winFromLines,
  won,
} from './teamOfferWalk';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { expectBlockedClear } from '@Tests/mutations/outcome/clearRecord';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { afterEach, expect, it, vi } from 'vitest';

// constants and types
import {
  FIRST_ROUND_LOSER_CONSOLATION,
  FIRST_MATCH_LOSER_CONSOLATION,
  MAIN,
  CONSOLATION,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';
import {
  BYE,
  TO_BE_PLAYED,
  ABANDONED,
  CANCELLED,
  DEFAULTED,
  WALKOVER,
  RETIRED,
  DOUBLE_WALKOVER,
} from '@Constants/matchUpStatusConstants';
import { CLEAR_SCORE, EXIT, STATUS } from '@Constants/matchUpActionConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import { SINGLES, DOUBLES } from '@Constants/eventConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  engine.reset();
});

const at = (roundNumber: number, roundPosition: number, stage = MAIN) =>
  defined(teams().find((m) => m.stage === stage && m.roundNumber === roundNumber && m.roundPosition === roundPosition));
it.each([true, false])(
  'keeps an entered result on the losing path when the original exit was carried %s',
  (carried) => {
    const first = start(FIRST_ROUND_LOSER_CONSOLATION, { attach: true, carry: true, size: 8 });
    if (carried) step(first, walkover);
    else winFromLines(first);
    winFromLines(at(1, 2));
    if (carried) {
      winFromLines(at(1, 3));
      winFromLines(at(1, 4));
      step(at(1, 2, CONSOLATION), { matchUpStatus: RETIRED, winningSide: 1 });
    }
    const final = at(carried ? 2 : 1, 1, CONSOLATION);
    step(defined(final.tieMatchUps?.[0]), won);
    step(at(carried ? 2 : 1, 1, CONSOLATION), { matchUpStatus: RETIRED, winningSide: 1 });
    const [offered] = submitOffers([first]);
    const status = offered.filter((o) => o.winningSide === 1).map((o) => o.matchUpStatus);
    expect(status).toEqual([]);
    // A standing receipt still protects the recorded result after the carry policy changes.
    if (carried) {
      expect(
        engine.attachPolicies({
          allowReplacement: true,
          policyDefinitions: { scoring: { propagateExitStatus: false } },
        }).success,
      ).toBe(true);
      expect(submitOffers([first])[0].filter((o) => o.winningSide === 1)).toEqual([]);
    }
  },
);

const calledOff = [{ matchUpStatus: ABANDONED }, { matchUpStatus: CANCELLED }] as const;
it('needs players to call off a line when the team would earn an aggregate win', () => {
  const first = start(SINGLE_ELIMINATION, { format: aggregate, carry: false });
  partial(first);
  const lines = defined(first.tieMatchUps);
  step(lines[0], walkover);
  step(lines[1], walkover);
  const standing = at(1, 1);
  expect(standing.winningSide).toBeUndefined();
  expect(standing.score?.scoreStringSide1).toBe('2-0');
  const [, idle, , deciding] = submitOffers([first]);
  for (const status of calledOff) {
    expect(deciding).not.toContainEqual(status);
    expect(idle).not.toContainEqual(status);
  }
});

it('needs players to call off a line when the team would lose its win', () => {
  const first = start(SINGLE_ELIMINATION, { carry: false });
  partial(first);
  const lines = defined(first.tieMatchUps);
  step(lines[0], walkover);
  step(lines[1], walkover);
  const [, deciding, , spare] = submitOffers([first]);
  for (const status of calledOff) {
    expect(deciding).not.toContainEqual(status);
    expect(spare).not.toContainEqual(status);
  }
  step(lines[2], walkover);
  const [, kept] = submitOffers([first]);
  for (const status of calledOff) expect(kept).not.toContainEqual(status);
});

it.each([true, false])(
  'checks line calls after a double exit has carried a team to a played final, manual %s',
  (manual) => {
    const first = start(SINGLE_ELIMINATION, { attach: true, manual, carry: false, size: 8 });
    if (!manual) step(defined(first.tieMatchUps?.[0]), won);
    step(first, { matchUpStatus: DOUBLE_WALKOVER });
    for (const position of [2, 3, 4]) step(at(1, position), walkover);
    step(at(2, 2), walkover);
    step(at(3, 1), walkover);
    const [, line] = submitOffers([first]);
    for (const status of calledOff) expect(line).not.toContainEqual(status);
  },
);

it.each([true, false])('keeps the feed eligibility after the winner plays on, decided by lines %s', (fromLines) => {
  const first = start(FIRST_MATCH_LOSER_CONSOLATION, { attach: fromLines, carry: false, size: 8 });
  if (fromLines) winFromLines(first);
  else step(first, walkover);
  step(at(1, 2), walkover);
  step(at(2, 1), { matchUpStatus: WALKOVER, winningSide: 2 });
  const [after] = submitOffers([first]);
  expect(after).not.toContainEqual({ matchUpStatus: DEFAULTED, winningSide: 1 });
  expect(after).not.toContainEqual({ matchUpStatus: fromLines ? WALKOVER : RETIRED, winningSide: 1 });
});

it('withholds calls on empty lines after a manual win', () => {
  const first = start(SINGLE_ELIMINATION, { manual: true, carry: false });
  const [, ...before] = submitOffers([first]);
  for (const line of before) expect(line.filter((o) => o.winningSide)).toEqual([]);
  step(first, walkover);
  const [, ...after] = submitOffers([first]);
  for (const line of after) expect(line).toEqual([]);
});

it.each([true, false])('requires both players for line offers even with an event waiver of %s', (waived) => {
  const team = start(SINGLE_ELIMINATION, { carry: false });
  const state = structuredClone(storedRecord());
  const event = defined(state.events?.[0]);
  if (waived) event.appliedPolicies = { scoring: { requireParticipantsForScoring: false } };
  const structure = defined(event.drawDefinitions?.[0].structures?.[0]);
  structure.appliedPolicies = {
    scoring: waived ? { requireAllPositionsAssigned: false } : { requireParticipantsForScoring: false },
  };
  expect(engine.setState(state).success).toBe(true);
  const [, ...lines] = submitOffers([team]);
  expect(lines).toHaveLength(3);
  for (const line of lines) expect(line).toEqual([]);
});

it('checks the losing path when carry is switched on after play', () => {
  const first = start(FIRST_ROUND_LOSER_CONSOLATION, { carry: false });
  step(first, walkover);
  step(at(1, 2), walkover);
  step(at(1, 1, CONSOLATION), { matchUpStatus: RETIRED, winningSide: 1 });
  expect(submitOffers([first])[0]).not.toContainEqual(walkover);
  expect(
    engine.attachPolicies({
      allowReplacement: true,
      policyDefinitions: { scoring: { propagateExitStatus: true } },
    }).success,
  ).toBe(true);
  const [after] = submitOffers([first]);
  expect(after).not.toContainEqual(walkover);
  expect(after).not.toContainEqual({ matchUpStatus: DEFAULTED, winningSide: 1 });
});

it('follows both teams through a bye and asks for every line', () => {
  start(SINGLE_ELIMINATION, { seed: 146, participantsCount: 3, attach: true });
  const bye = defined(teams().find((m) => m.matchUpStatus === BYE));
  const first = defined(teams().find((m) => m.roundNumber === 1 && m.matchUpStatus !== BYE));
  const after = step(first, walkover);
  expect(after(bye)).toEqual([]);
  for (const line of defined(bye.tieMatchUps)) expect(after(line)).toEqual([]);
  winFromLines(at(2, 1));
});

it.each([SINGLES, DOUBLES] as const)('leaves individual offers unchanged after a carried exit in %s', (eventType) => {
  individual(eventType, eventType === SINGLES ? 147 : 148);
  const atMain = (position: number) =>
    defined(drawMatches().find((m) => m.stage === MAIN && m.roundNumber === 1 && m.roundPosition === position));
  const [first, second] = [atMain(1), atMain(2)];
  const after = step(first, walkover);
  for (const outcome of calledOff) expect(after(second)).not.toContainEqual(outcome);
  const next = step(second, won);
  expect(drawMatches().some((m) => m.stage === CONSOLATION && m.matchUpStatus === WALKOVER)).toBe(true);
  const third = atMain(3);
  expect(next(third)).not.toContainEqual({ matchUpStatus: CANCELLED });
  step(third, { matchUpStatus: CANCELLED });
});

// Before either team arrives, a called-off final line still blocks these
// three automatic clears at entry even though the query offers them.
// Submit each one explicitly so the other walks still require success.
function checkSemifinalClears(targets: HydratedMatchUp[], final: HydratedMatchUp) {
  const before = structuredClone(storedRecord());
  const notice = vi.fn();
  deleteNotices();
  setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: notice } });
  for (const { matchUpId } of targets) {
    const { validActions, error } = engine.matchUpActions({ drawId, matchUpId });
    expect(error).toBeUndefined();
    const calls = defined(validActions).filter(
      (a) =>
        a.type === CLEAR_SCORE ||
        ((a.type === STATUS || a.type === EXIT) && a.payload?.outcome && !a.payload.matchUpStatuses),
    );
    expect(calls.map((a) => a.type)).toEqual([CLEAR_SCORE]);
    const clear = defined(calls[0].payload);
    expect(clear).toMatchObject({ drawId, matchUpId, outcome: { matchUpStatus: TO_BE_PLAYED } });
    expectBlockedClear(engine.setMatchUpStatus(structuredClone(clear)), final.matchUpId);
    expect(storedRecord()).toStrictEqual(before);
    expect(notice).not.toHaveBeenCalled();
  }
  setSubscriptions({ subscriptions: {} });
}

it.each([false, true])(
  'checks an entered line in the empty final before changing an earlier line, manual %s',
  (manual) => {
    const first = start(SINGLE_ELIMINATION, { seed: 151, attach: true, manual });
    const [one, two] = defined(first.tieMatchUps);
    step(one, won);
    const before = step(two, { winningSide: 2 });
    const final = at(2, 1);
    const finalLine = defined(final.tieMatchUps?.[0]);
    const abandoned = { matchUpStatus: ABANDONED } as const;
    expect(before(finalLine)).not.toContainEqual(abandoned);
    const targets = [first, one, two];
    for (const target of targets) expect(before(target)).toContainEqual(abandoned);
    if (manual) {
      const after = step(finalLine, abandoned);
      for (const target of targets) expect(after(target).filter((o) => o.matchUpStatus !== TO_BE_PLAYED)).toEqual([]);
    } else {
      expect(engine.setMatchUpStatus({ drawId, matchUpId: finalLine.matchUpId, outcome: abandoned }).success).toBe(
        true,
      );
      checkSemifinalClears(targets, final);
    }
    const [, offered] = submitOffers([at(2, 1)]);
    const clear = defined(offered.find((o) => o.matchUpStatus === TO_BE_PLAYED));
    const reopened = step(finalLine, clear);
    expect(reopened(one)).toEqual(before(one));
  },
);
