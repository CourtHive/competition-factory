import { decideTeamByLines } from '@Tests/testHarness/teamByLines';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { LINEUPS } from '@Constants/extensionConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { DrawDefinition } from '@Types/tournamentTypes';
import engine from '@Engines/syncEngine';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { entry, match, standingOutcomes, orderedAssignments } from '@Tests/testHarness/outcome/standingOutcomes';
import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { won } from '@Tests/testHarness/outcome/directionFixtures';
import { toEngineOutcome } from '../../../scoreEntryState/engineOutcome';
import POLICY_SCHEDULING_DEFAULT from '@Fixtures/policies/POLICY_SCHEDULING_DEFAULT';
import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { clear, draw, drawId, stored } from './clearRecord';
import { defined } from '@Tests/helpers/defined';
import { describe, expect, it } from 'vitest';

// constants and types
import { MODIFY_POSITION_ASSIGNMENTS } from '@Constants/topicConstants';
import { TEAM, SINGLES, DOUBLES } from '@Constants/matchUpTypes';
import {
  INCOMPATIBLE_MATCHUP_STATUS,
  INVALID_VALUES,
  NO_VALID_ACTIONS,
  RESULTS_DOWNSTREAM,
} from '@Constants/errorConditionConstants';
import {
  AWAITING_RESULT,
  BYE,
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  INCOMPLETE,
  IN_PROGRESS,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
  DEAD_RUBBER,
} from '@Constants/matchUpStatusConstants';
import {
  COMPASS,
  CURTIS_CONSOLATION,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  OLYMPIC,
  PLAYOFF,
  QUALIFYING,
  ROUND_ROBIN,
  ROUND_ROBIN_WITH_PLAYOFF,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';

const check = standingOutcomes('savedOutcomes');
const left = match(1);
const right = match(1, 2);
const next = match(2);
const win = { winningSide: 1 };
const both = { matchUpStatus: DOUBLE_WALKOVER };
const walk = { matchUpStatus: WALKOVER, winningSide: 1 };
const carry = { propagateExitStatus: true };
const pending = { progression: { doubleExitPropagateBye: false } };
const partial = { sets: [{ setNumber: 1, side1Score: 3, side2Score: 1 }] };
const strings = { scoreStringSide1: '', scoreStringSide2: '' };
const forms = [
  {},
  { score: undefined },
  { winningSide: undefined },
  { score: undefined, winningSide: undefined },
  { score: { sets: [] } },
  { score: strings },
];

it.each([1, 2])('advanceAfterBye sends side %i and its opponent to different terminal byes', (winningSide) => {
  const options = { profile: { drawType: PLAYOFF, participantsCount: 7 }, seed: 100377 };
  const opening = (position: number, outcome: object) => entry(match(1, position, '1-8'), outcome, carry);
  const first = opening(2, both);
  const last = [opening(3, win), opening(4, win), entry(match(2, 2, '1-8'), both, carry)];
  const change = entry(match(1, 2, '5-8'), { winningSide }, carry);
  check('advanceAfterBye ' + winningSide, options, [first, ...last], change, [...last, first, change]);
  expect(match(2, 1, '5-8')()).toMatchObject({ matchUpStatus: BYE, drawPositions: [2, winningSide + 2] });
  expect(match(1, 1, '7-8')().matchUpStatus).toBe(BYE);
});

it.each([FEED_IN_CHAMPIONSHIP, ROUND_ROBIN, SINGLE_ELIMINATION])('assignmentChangeNotices in %s', (drawType) => {
  const options = { profile: { drawType }, seed: 11 };
  const label = 'assignmentChangeNotices ' + drawType;
  const start = entry(left, win);
  const swap = entry(left, { winningSide: 2 }, { allowChangePropagation: true });
  const remove = entry(left, {}, { removeScore: true });
  const assignments = ({ notices }: { notices: string[] }) =>
    notices.filter((n) => n.startsWith(MODIFY_POSITION_ASSIGNMENTS + ' '));
  const count = drawType === SINGLE_ELIMINATION ? 0 : 1;
  expect(assignments(check(label + ' placed', options, [], start, [start]))).toHaveLength(count);
  expect(
    assignments(check(label + ' switched', options, [start], swap, [entry(left, { winningSide: 2 })])),
  ).toHaveLength(count);
  expect(assignments(check(label + ' removed', options, [start, swap], remove, []))).toHaveLength(count);
  if (drawType !== ROUND_ROBIN) {
    const correction = entry(left, won(1));
    expect(assignments(check(label + ' score', options, [start], correction, [correction]))).toHaveLength(0);
  }
});

it('automaticResultScoredTimes keeps the first award time then withdraws it', () => {
  const options = { seed: 4000, policyDefinitions: POLICY_SCHEDULING_DEFAULT };
  const arrival = entry(right, win, {}, '2026-09-12T10:00:00.000Z');
  const origin = entry(left, both);
  const replaced = { matchUpStatus: DOUBLE_DEFAULT };
  const correction = entry(left, replaced, {}, '2026-09-12T12:00:00.000Z');
  check('automaticResultScoredTimes award', options, [arrival], origin, [arrival, origin]);
  check('automaticResultScoredTimes corrected', options, [arrival, origin], correction, [
    arrival,
    entry(left, replaced),
  ]);
  expect(next().schedule?.scoredTime).toBe('2026-09-12T11:00:00.000Z');
  check('automaticResultScoredTimes withdrawn', options, [arrival, origin], entry(left, clear), [arrival]);
  expect(next().schedule ?? {}).not.toHaveProperty('scoredTime');
  // removeScore also requests a blank score on the source. The fresh fixture carries
  // those empty strings without awarding a walkover.
  const reset = {
    ...arrival,
    before: () => {
      left().score = { ...strings };
    },
  };
  check('automaticResultScoredTimes removeScore', options, [arrival, origin], entry(left, {}, { removeScore: true }), [
    reset,
  ]);
  expect(next().schedule ?? {}).not.toHaveProperty('scoredTime');
  expect(left().score).toStrictEqual(strings);
});

it('byeArrivalScore carries the cleared score past a bye', () => {
  const receiver = match(2, 1, 'Consolation');
  const options = {
    profile: { drawType: FEED_IN_CHAMPIONSHIP },
    setup: () => {
      receiver().score = { ...strings };
    },
  };
  const arrival = entry(right, win);
  const exit = entry(left, both);
  check('byeArrivalScore', options, [arrival], exit, [exit, arrival]);
  expect(receiver().score).toStrictEqual(strings);
});

describe.each([WALKOVER, DEFAULTED])('clearCarriedExit %s', (matchUpStatus) => {
  const options = { profile: { drawType: COMPASS } };
  const origin = entry(left, { matchUpStatus, winningSide: 1 }, carry);
  const arrival = entry(right, won(1), carry);
  const label = 'clearCarriedExit ' + matchUpStatus;
  it('withdraws either end of the award', () => {
    for (const [i, fields] of forms.entries()) {
      const outcome = { matchUpStatus: TO_BE_PLAYED, ...fields };
      check(label + ' arrival ' + i, options, [origin, arrival], entry(right, outcome, carry), [origin]);
      expect(match(1, 1, 'West')().matchUpStatus).toBe(matchUpStatus);
      check(label + ' origin ' + i, options, [origin, arrival], entry(left, outcome, carry), [arrival]);
      expect(match(1, 1, 'South')()).not.toHaveProperty('sideExitProvenance');
    }
  });
  it('leaves a bad request untouched', () => {
    const history = [origin, arrival];
    check(
      label + ' games',
      options,
      history,
      entry(left, { matchUpStatus: TO_BE_PLAYED, score: partial }, carry),
      history,
      INCOMPATIBLE_MATCHUP_STATUS,
    );
    check(
      label + ' winner',
      options,
      history,
      entry(left, { matchUpStatus: TO_BE_PLAYED, winningSide: 2 }, carry),
      history,
      INVALID_VALUES,
    );
    check(label + ' unnamed', options, history, entry(left, { score: { sets: [] } }, carry), history, NO_VALID_ACTIONS);
  });
});

it.each([FIRST_MATCH_LOSER_CONSOLATION, FIRST_ROUND_LOSER_CONSOLATION, COMPASS])('clearFedAward in %s', (drawType) => {
  const options = { profile: { drawType }, seed: 9000230, policyDefinitions: pending };
  const source = entry(left, both, { propagateExitStatus: false });
  for (const matchUpStatus of [WALKOVER, DEFAULTED, RETIRED]) {
    const outcome = { matchUpStatus, winningSide: 1, ...(matchUpStatus === RETIRED && { score: partial }) };
    const arrival = entry(right, outcome, { propagateExitStatus: false });
    check('clearFedAward ' + drawType + ' ' + matchUpStatus, options, [source, arrival], entry(right, clear), [source]);
    expect(stored(defined(right().loserMatchUpId)).matchUpStatus).toBe(WALKOVER);
  }
});

it.each([FIRST_MATCH_LOSER_CONSOLATION, FIRST_ROUND_LOSER_CONSOLATION, FEED_IN_CHAMPIONSHIP])(
  'clearSingleAward in %s',
  (drawType) => {
    const arrival = entry(right, won(1), carry);
    for (const first of [true, false])
      for (const matchUpStatus of [WALKOVER, DEFAULTED, RETIRED]) {
        for (const retire of matchUpStatus === RETIRED ? [false, true] : [false]) {
          const outcome = { matchUpStatus, winningSide: 1, ...(matchUpStatus === RETIRED && { score: partial }) };
          const source = entry(left, outcome, { ...carry, propagateRetirementAsExit: retire });
          const history = first ? [source, arrival] : [arrival, source];
          check(
            ['clearSingleAward', drawType, matchUpStatus, first, retire].join(' '),
            { profile: { drawType } },
            history,
            entry(right, clear, carry),
            [source],
          );
        }
      }
  },
);

it('clearLinkedFinal protects an entered result on the winner path', () => {
  const history = [left, right, next].map((target) => entry(target, won(1), carry));
  const { result } = check(
    'clearLinkedFinal held',
    { profile: { drawType: DOUBLE_ELIMINATION } },
    history,
    entry(left, clear, carry),
    history,
    RESULTS_DOWNSTREAM,
  );
  expect(result.context).toStrictEqual({ blockingMatchUpId: next().matchUpId });
});

it('closedFinal removes the old provisional Decider bye and undefined keys', () => {
  const rematch = match(1, 1, 'Decider');
  const options = {
    profile: { drawType: DOUBLE_ELIMINATION },
    seed: 400101,
    policyDefinitions: { progression: { doubleExitPropagateBye: true } },
  };
  const finalists = [left, right, match(1, 3), match(1, 4), next, match(2, 2)].map((target) =>
    entry(target, win, carry),
  );
  const final = match(3);
  const stale = () => {
    const structure = draw().structures?.find((s) => s.structureName === 'Decider');
    Object.assign(defined(positionAssignmentsOf(structure)?.[0]), { bye: true, byeFromPropagation: true });
    Object.assign(rematch(), {
      matchUpStatus: BYE,
      winningSide: undefined,
      score: undefined,
      matchUpFormat: undefined,
    });
  };
  check(
    'closedFinal reopened',
    options,
    [...finalists, entry(final, both, carry)],
    { ...entry(final, clear, carry), before: stale },
    finalists,
  );
  expect(rematch().matchUpStatus).toBe(TO_BE_PLAYED);
});

it.each([true, false])('qualifyingFinalChanged with initial placement %s', (autoPlaceQualifiers) => {
  const qualifyingProfiles = [
    { structureProfiles: [{ stageSequence: 1, drawSize: 8, qualifyingPositions: 2, participantsCount: 8 }] },
  ];
  const options = { profile: { participantsCount: 6, qualifyingProfiles }, seed: 5 };
  const openings = [1, 2].map((p) => entry(match(1, p, QUALIFYING), win));
  const final = match(2, 1, QUALIFYING);
  const placement = { policyDefinitions: { progression: { autoPlaceQualifiers } } };
  const change = entry(
    final,
    { winningSide: 2 },
    { policyDefinitions: { progression: { autoReplaceQualifiers: true } } },
  );
  const { result } = check(
    'qualifyingFinalChanged ' + autoPlaceQualifiers,
    options,
    [...openings, entry(final, win, placement)],
    change,
    [...openings, entry(final, { winningSide: 2 }, placement)],
  );
  expect(result.qualifierReplaced).toBe(autoPlaceQualifiers || undefined);
});

describe.each([8, 16])('linked final with %i players', (drawSize) => {
  const options = { profile: { drawType: DOUBLE_ELIMINATION, drawSize } };
  it.each([true, false])('enters the exit first and last, propagation %s', (propagateExitStatus) => {
    const params = { propagateExitStatus };
    const vacancies = Array.from({ length: drawSize / 2 - 1 }, (_, i) => entry(match(1, i + 1), both, params));
    const source = match(1, drawSize / 2);
    for (const matchUpStatus of [DEFAULTED, WALKOVER])
      for (const winningSide of [1, 2]) {
        const label = [drawSize, matchUpStatus, winningSide, propagateExitStatus].join(' ');
        const exit = entry(source, { matchUpStatus, winningSide }, params);
        const openings = [...vacancies, exit];
        check('linkedFinalEntryOrder last ' + label, options, vacancies, exit, openings);
        check('linkedFinalEntryOrder first ' + label, options, [exit, ...vacancies.slice(1)], vacancies[0], [
          exit,
          ...vacancies.slice(1),
          vacancies[0],
        ]);
        check('clearLinkedFinal exit ' + label, options, openings, entry(source, clear, params), vacancies);
        check('clearLinkedFinal vacancy ' + label, options, openings, entry(left, clear, params), openings.slice(1));
      }
  });
});

it.each([true, false])('curtisFeederWithdrawal with propagation %s', (propagateExitStatus) => {
  const options = {
    profile: { drawSize: 32, drawType: CURTIS_CONSOLATION },
    seed: 12,
    policyDefinitions: { progression: { doubleExitPropagateBye: true } },
  };
  const params = { propagateExitStatus };
  const defaultBoth = { matchUpStatus: DOUBLE_DEFAULT };
  const opposite = { matchUpStatus: WALKOVER, winningSide: 2 };
  const exits: [number, number, object][] = [
    [1, 3, defaultBoth],
    [1, 5, won(2)],
    [1, 15, both],
    [1, 11, won(1)],
    [1, 12, opposite],
    [1, 6, both],
    [1, 13, both],
    [1, 1, won(1)],
    [1, 7, won(1)],
    [1, 4, opposite],
    [1, 2, both],
    [3, 1, both],
    [1, 16, won(2)],
    [1, 14, walk],
    [3, 4, defaultBoth],
    [1, 8, won(2)],
    [2, 6, defaultBoth],
    [2, 4, won(2)],
    [3, 2, defaultBoth],
  ];
  const openings = exits.map(([round, p, outcome]) => entry(match(round, p, 'Main'), outcome, params));
  const survivors = openings.filter((_, i) => exits[i][0] !== 3 || exits[i][1] !== 4);
  const label = 'curtisFeederWithdrawal ' + propagateExitStatus;
  const source = match(3, 4, 'Main');
  const relabel = entry(source, both, params);
  for (const [kind, outcome] of [
    ['win', won(1)],
    ['walk', walk],
    ['relabel', both],
  ] as const) {
    const change = entry(source, outcome, params);
    check(
      label + ' ' + kind,
      options,
      openings,
      change,
      openings.map((action, i) => (exits[i][0] === 3 && exits[i][1] === 4 ? change : action)),
    );
  }
  check(label + ' clear', options, openings, entry(source, clear, params), survivors);
  check(label + ' after relabel', options, [...openings, relabel], entry(source, clear, params), survivors);
});

it.each([COMPASS, CURTIS_CONSOLATION])('settledWinnerReentry after an award in %s', (drawType) => {
  const compass = drawType === COMPASS;
  const options = {
    profile: { drawType, drawSize: 16, participantsCount: compass ? 13 : 15 },
    seed: compass ? 6141834 : 20460127,
    policyDefinitions: pending,
  };
  const opposite = { matchUpStatus: WALKOVER, winningSide: 2 };
  const results = compass
    ? [opposite, win, win]
    : [{ matchUpStatus: DEFAULTED, winningSide: 1 }, walk, win, both, win, both, walk];
  const openings = results.map((outcome, i) => entry(match(1, i + 2), outcome, carry));
  const repeat = entry(match(1, 2, compass ? 'West' : 'Consolation 1'), compass ? { winningSide: 2 } : opposite, carry);
  const history = compass ? [...openings, repeat] : openings;
  check('settledWinnerReentry ' + drawType, options, history, repeat, history);
});

describe.each([false, true])('unscoredReceivers propagation %s', (propagateExitStatus) => {
  const params = { propagateExitStatus };
  const options = { profile: { drawSize: 4 }, policyDefinitions: pending };
  const arrival = entry(right, win, params);
  const label = 'unscoredReceivers ' + propagateExitStatus;
  it('keeps the score absent in both arrival orders', () => {
    for (const matchUpStatus of [DOUBLE_WALKOVER, DOUBLE_DEFAULT])
      for (const first of [true, false]) {
        const source = entry(left, { matchUpStatus }, params);
        const history = first ? [arrival, source] : [source, arrival];
        const name = [label, matchUpStatus, first].join(' ');
        check(name + ' awarded', options, [history[0]], history[1], [source, arrival]);
        expect(next()).not.toHaveProperty('score');
        const remove = entry(right, clear, params);
        check(name + ' pending', options, history, remove, [source]);
        expect(next()).not.toHaveProperty('winningSide');
        check(name + ' cleared', options, [...history, remove], entry(left, clear, params), []);
        expect(next()).not.toHaveProperty('score');
      }
  });
  it('keeps scored games before and after the second arrival', () => {
    const outcome = toEngineOutcome({ matchUpStatus: DEFAULTED, winningSide: 2, ...partial });
    const base = [entry(left, win, params), entry(next, outcome, params)];
    const full = [base[0], arrival, base[1]];
    for (const [step, history, target] of [
      ['pending', base, left],
      ['left', full, left],
      ['right', full, right],
    ] as const) {
      const { result } = check(
        label + ' held ' + step,
        options,
        history,
        entry(target, clear, params),
        history,
        RESULTS_DOWNSTREAM,
      );
      expect(result.context).toStrictEqual({ blockingMatchUpId: next().matchUpId });
      expect(next().score?.sets).toStrictEqual(partial.sets);
    }
  });
});

it.each([IN_PROGRESS, INCOMPLETE, AWAITING_RESULT])('recordedWinnerCall reopened as %s', (matchUpStatus) => {
  const outcome = {
    matchUpStatus,
    ...(matchUpStatus !== AWAITING_RESULT && { score: { sets: [{ setNumber: 1, side1Score: 3, side2Score: 2 }] } }),
  };
  const change = entry(left, outcome);
  // Awaiting a ruling retains the submitted games and their original scoring time.
  // Give the fresh match the score alone, with neither a decision nor an advance.
  const before = () => {
    left().score = structuredClone(won(1).score);
    left().schedule = { scoredTime: '2026-09-12T11:00:00.000Z' };
  };
  const standing = matchUpStatus === AWAITING_RESULT ? { ...change, before } : change;
  check('recordedWinnerCall ' + matchUpStatus, {}, [entry(left, won(1))], change, [standing]);
  expect(left()).not.toHaveProperty('winningSide');
  if (matchUpStatus === INCOMPLETE) {
    const finalists = [entry(left, won(1)), entry(right, won(1))];
    const reopen = entry(next, outcome);
    check('recordedWinnerCall final', { profile: { drawSize: 4 } }, [...finalists, entry(next, won(1))], reopen, [
      ...finalists,
      reopen,
    ]);
  }
});

it('recordedWinnerCall corrects a round robin result to a tie', () => {
  const options = { profile: { drawType: ROUND_ROBIN, drawSize: 4, matchUpFormat: 'SET1-S:P32' } };
  const decisive = entry(left, {
    matchUpStatus: COMPLETED,
    winningSide: 1,
    score: { sets: [{ setNumber: 1, side1Score: 17, side2Score: 15, winningSide: 1 }] },
  });
  const tie = entry(left, {
    matchUpStatus: COMPLETED,
    score: { sets: [{ setNumber: 1, side1Score: 16, side2Score: 16 }] },
  });
  check('recordedWinnerCall tie', options, [decisive], tie, [tie]);
  expect(left().matchUpStatus).toBe(COMPLETED);
  expect(left()).not.toHaveProperty('winningSide');
});

it('noticeEventCompared attributes a carried award to its own draw', () => {
  const other = { tournamentId: 'untouched', tournamentName: 'Other tournament' };
  const options = {
    seed: 4000,
    setup: () => {
      const record = structuredClone(storedRecord());
      expect(engine.setState([record, { ...other }]).success).toBe(true);
    },
  };
  const arrival = entry(right, win);
  const source = entry(left, both);
  const prior = () => {
    const schedule = defined(right().schedule);
    delete schedule.scoredTime;
  };
  const observed = { ...source, before: prior };
  const { notices } = check('noticeEventCompared awarded', options, [arrival], observed, [arrival, observed]);
  expect(right().schedule).not.toHaveProperty('scoredTime');
  expect(notices.length).toBeGreaterThan(0);
  for (const notice of notices) expect(notice).not.toContain(other.tournamentId);
  const repeated = check('noticeEventCompared repeated', options, [arrival, observed], source, [arrival, observed]);
  expect(repeated.notices.filter((n) => n.startsWith(MODIFY_POSITION_ASSIGNMENTS + ' '))).toEqual([]);
});

const { DOMINANT_DUO, LAVER_CUP, USTA_COLLEGE } = tieFormatConstants;
const team = (drawSize: number, drawType: string = SINGLE_ELIMINATION, tieFormatName: string = DOMINANT_DUO) => ({
  lineUps: true,
  profile: { drawSize, drawType, eventType: TEAM, tieFormat: resolveTieFormat(tieFormatName) },
});
const line = (target: ReturnType<typeof match>, index: number) => () => defined(target().tieMatchUps?.[index]);

it('clearResultFields clears a dead rubber without disturbing a decided dual', () => {
  const options = team(2);
  const wins = [0, 1].map((i) => entry(line(left, i), walk));
  const last = line(left, 2);
  check(
    'clearResultFields dead rubber',
    options,
    [...wins, entry(last, { matchUpStatus: DEAD_RUBBER })],
    entry(last, clear),
    wins,
  );
  expect(left().winningSide).toBe(1);
});

it.each([1, 2] as const)('clearResultFields withdraws a result beside a bye, side %i', (side) => {
  const options = { profile: { drawSize: 4, participantsCount: 3 } };
  const target = () => (left().matchUpStatus === BYE ? right() : left());
  check('clearResultFields bye ' + side, options, [entry(target, won(side))], entry(target, clear), []);
  for (const key of ['winningSide', 'score', 'sideStatusCodes', 'matchUpStatusCode'])
    expect(target()).not.toHaveProperty(key);
});

it('clearResultFields clears the final without losing the games of the entrants', () => {
  const options = { profile: { drawSize: 4 } };
  const finalists = [entry(left, won(1)), entry(right, won(2))];
  const played = entry(next, won(1));
  for (const [i, fields] of forms.entries()) {
    check(
      'clearResultFields final ' + i,
      options,
      [...finalists, played],
      entry(next, { matchUpStatus: TO_BE_PLAYED, ...fields }),
      finalists,
    );
    expect(next()).not.toHaveProperty('score');
  }
});

it('dualKeepsOwnDecision keeps a carried default through both line results', () => {
  const options = team(8, FEED_IN_CHAMPIONSHIP);
  const singles = () => defined(left().tieMatchUps?.find((m) => m.matchUpType === SINGLES));
  const doubles = () => defined(left().tieMatchUps?.find((m) => m.matchUpType === DOUBLES));
  const manual = entry(left, { matchUpStatus: DEFAULTED, winningSide: 1 }, carry);
  const first = entry(singles, won(1));
  const decider = entry(doubles, win, carry);
  check('dualKeepsOwnDecision pending', options, [manual], first, [manual, first]);
  expect(left().matchUpStatus).toBe(DEFAULTED);
  check('dualKeepsOwnDecision decided', options, [manual, first], decider, [manual, first, decider]);
  expect(left()).toMatchObject({ matchUpStatus: DEFAULTED, winningSide: 1 });
  expect([singles().winningSide, doubles().winningSide]).toEqual([1, 1]);
  expect(stored(defined(left().loserMatchUpId)).sideExitProvenance).toBeDefined();
});

it.each([COMPASS, OLYMPIC])('clearSingleAward releases a TEAM line in %s', (drawType) => {
  const options = {
    ...team(8, drawType),
    setup: () => {
      // A pre-existing empty pair of sides in the next dual must survive withdrawal.
      const onward = stored(defined(right().winnerMatchUpId));
      onward.sides = [{ sideNumber: 1 }, { sideNumber: 2 }];
    },
  };
  const singles = (index: number) => () =>
    defined(right().tieMatchUps?.filter((m) => m.matchUpType === SINGLES)[index]);
  const first = entry(singles(0), won(1), carry);
  const second = entry(singles(1), won(1), carry);
  const origin = entry(left, walk, carry);
  check('clearSingleAward TEAM ' + drawType, options, [origin, first, second], entry(singles(1), clear, carry), [
    origin,
    first,
  ]);
  expect(right()).not.toHaveProperty('winningSide');
});

describe.each([SINGLE_ELIMINATION, FIRST_MATCH_LOSER_CONSOLATION, TEAM])('emptyExitScores in %s', (kind) => {
  const options = { ...(kind === TEAM ? team(4) : { profile: { drawSize: 16, drawType: kind } }), seed: 11 };
  it.each([DEFAULTED, WALKOVER, DOUBLE_DEFAULT, DOUBLE_WALKOVER] as const)(
    'distinguishes omitted and blank scores for %s',
    (matchUpStatus) => {
      const double = matchUpStatus === DOUBLE_DEFAULT || matchUpStatus === DOUBLE_WALKOVER;
      const drawMatch = double ? left : next;
      const target = kind === TEAM ? line(left, 0) : drawMatch;
      const history = kind === TEAM || double ? [] : [entry(left, win)];
      const side = kind === TEAM ? 1 : 2;
      const outcome = { matchUpStatus, winningSide: double ? undefined : side };
      for (const [name, input] of [
        ['absent', outcome],
        ['strings', { ...outcome, score: strings }],
        ['dialog', toEngineOutcome(outcome)],
      ] as const) {
        check(['emptyExitScores', kind, matchUpStatus, name].join(' '), options, history, entry(target, input), [
          ...history,
          entry(target, outcome),
        ]);
        expect(target()).not.toHaveProperty('score');
      }
    },
  );
});

function assignTeam(selected: HydratedMatchUp) {
  const id = selected.matchUpId;
  const lineUps: NonNullable<DrawDefinition['lineUps']> = defined(
    firstClassOrExtension({ element: draw(), attribute: 'lineUps', name: LINEUPS }),
  );
  stored(id).sides = defined(selected.sides).map(({ sideNumber, displaySideNumber, drawPosition, participantId }) => ({
    sideNumber,
    displaySideNumber,
    drawPosition,
    lineUp: structuredClone(defined(lineUps[defined(participantId)])),
  }));
}

// Exercise each walk's team and draw in isolation. The long walks keep their
// mixed histories. Here every correction or withdrawal has a short reconstruction.
const walks = [
  [1, SINGLE_ELIMINATION, 8, USTA_COLLEGE],
  [2, SINGLE_ELIMINATION, 8, LAVER_CUP],
  [3, ROUND_ROBIN, 4, USTA_COLLEGE],
  [4, ROUND_ROBIN_WITH_PLAYOFF, 8, DOMINANT_DUO],
  [5, FEED_IN_CHAMPIONSHIP, 8, DOMINANT_DUO],
  [6, FIRST_MATCH_LOSER_CONSOLATION, 8, DOMINANT_DUO],
  [7, COMPASS, 8, DOMINANT_DUO],
  [8, DOUBLE_ELIMINATION, 8, DOMINANT_DUO],
] as const;
it.each(walks)('recordedTeamCall seed %i in %s', (seed, drawType, drawSize, format) => {
  let id: string;
  let partner: string;
  const options = {
    seed,
    lineUps: true,
    profile: {
      ...team(drawSize, drawType, format).profile,
      ...(seed === 2 && { participantsCount: 7 }),
      ...(seed === 6 && { participantsCount: 6 }),
    },
    setup: () => {
      const matches = engine.allTournamentMatchUps({ inContext: true }).matchUps;
      const unplayed = matches.filter(
        (m) => m.tieMatchUps?.length && m.matchUpStatus === TO_BE_PLAYED && m.sides?.every((s) => s.participantId),
      );
      const selected = defined(unplayed[0]);
      id = selected.matchUpId;
      assignTeam(selected);
      partner = defined(unplayed.find((m) => m.matchUpId !== id && m.structureId === selected.structureId)).matchUpId;
    },
  };
  const dual = () => stored(id);
  const singles = () => defined(dual().tieMatchUps?.find((m) => m.matchUpType === SINGLES));
  const first = entry(singles, won(1));
  const other = entry(singles, won(2));
  const manual = entry(dual, win, { disableAutoCalc: true });
  const label = 'recordedTeamCall ' + seed;
  check(label + ' line', options, [], first, [first]);
  check(label + ' manual line', options, [manual], first, [manual, first]);
  expect(dual().winningSide).toBe(1);
  check(label + ' manual correction', options, [manual, first], other, [manual, other]);
  expect(dual().winningSide).toBe(1);
  check(label + ' manual withdrawal', options, [manual, first, other], entry(singles, clear), [manual]);
  expect(dual().winningSide).toBe(1);
  if (seed === 2 || seed === 6) {
    const bye = () =>
      stored(
        defined(
          engine
            .allTournamentMatchUps({ inContext: true })
            .matchUps.find((m) => m.tieMatchUps?.length && m.matchUpStatus === BYE),
        ).matchUpId,
      );
    const request =
      seed === 2
        ? entry(bye, { matchUpStatus: TO_BE_PLAYED })
        : entry(
            () => defined(bye().tieMatchUps?.find((m) => m.matchUpType === SINGLES)),
            { matchUpStatus: TO_BE_PLAYED, score: strings },
            carry,
          );
    check(label + ' bye clear', options, [], { ...request, unchanged: true }, []);
  }
  // Keep the other team result in both draws when the double exit is removed.
  const setup = () => {
    options.setup();
    if (drawType === ROUND_ROBIN || drawType === ROUND_ROBIN_WITH_PLAYOFF)
      decideTeamByLines({ drawId, matchUpId: partner, winningSide: 1 });
  };
  check(label + ' remove double exit', { ...options, setup }, [entry(singles, both)], entry(dual, clear), []);
});

it.each([FEED_IN_CHAMPIONSHIP, FEED_IN_CHAMPIONSHIP_TO_SF, DOUBLE_ELIMINATION])(
  'clearFedAward keeps the other loser link in %s',
  (drawType) => {
    const options = { profile: { drawType }, seed: 5, policyDefinitions: pending };
    const params = { propagateExitStatus: false };
    const opening = [1, 2, 3, 4].map((p) => entry(match(1, p, 'Main'), won(1), params));
    const receiving = match(
      1,
      drawType === DOUBLE_ELIMINATION ? 1 : 2,
      drawType === DOUBLE_ELIMINATION ? 'Backdraw' : 'Consolation',
    );
    const standing = [...opening, entry(receiving, both, params)];
    const feeder = match(2, 1, 'Main');
    for (const matchUpStatus of [WALKOVER, DEFAULTED]) {
      const played = entry(feeder, { matchUpStatus, winningSide: 1 }, params);
      check(
        'clearFedAward independent ' + drawType + ' ' + matchUpStatus,
        options,
        [...standing, played],
        entry(feeder, clear, params),
        standing,
      );
    }
  },
);

it('emptyExitScores keeps played games on a default and drops them on a walkover', () => {
  const options = { profile: { drawSize: 4 } };
  const game = entry(left, { matchUpStatus: IN_PROGRESS, score: partial });
  const submitted = entry(left, { matchUpStatus: DEFAULTED, winningSide: 1, score: partial });
  check('emptyExitScores played default', options, [game], entry(left, { matchUpStatus: DEFAULTED, winningSide: 1 }), [
    submitted,
  ]);
  expect(left().score?.sets).toStrictEqual(partial.sets);
  const blank = entry(left, { ...walk, score: partial });
  check('emptyExitScores walkover', options, [], blank, [entry(left, walk)]);
  expect(left()).not.toHaveProperty('score');
});

it('clearResultFields keeps the local tie format when the dual is cleared', () => {
  const options = {
    ...team(2),
    setup: () => {
      const dual = defined(
        engine.allTournamentMatchUps({ inContext: true }).matchUps.find((m) => m.matchUpId === left().matchUpId),
      );
      assignTeam(dual);
      left().tieFormat = { ...defined(dual.tieFormat), tieFormatName: 'Local format' };
    },
  };
  const opening = entry(line(left, 0), walk);
  check('clearResultFields local format', options, [opening], entry(left, clear), []);
  expect(left().tieFormat?.tieFormatName).toBe('Local format');
});

it('compares collection membership without changing identity or the order of other lists', () => {
  const first = { collectionId: 'a', collectionPosition: 1 };
  const second = { collectionId: 'a', collectionPosition: 2 };
  const other = { collectionId: 'b', collectionPosition: 1 };
  const member = { collectionAssignments: [other, second, first] };
  const original = [member, member, { collectionAssignments: [first] }];
  const ordered = orderedAssignments(original);
  expect(ordered[0]).toBe(ordered[1]);
  expect(ordered[0].collectionAssignments).toStrictEqual([first, second, other]);
  expect(ordered[0].collectionAssignments[0]).toBe(ordered[2].collectionAssignments[0]);
  expect(member.collectionAssignments).toStrictEqual([other, second, first]);
});
