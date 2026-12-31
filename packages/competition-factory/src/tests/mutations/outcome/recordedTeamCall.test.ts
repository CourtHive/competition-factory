import { isRecordedHere } from '@Helpers/drawTopology/sideExitProvenance';
import { reportOfferedActions, takeOfferedResult } from '@Tests/testHarness/offeredActions';
import { previouslyDeclaredWinner } from '@Tests/testHarness/outcome/manualTeamWinner';
import { exitScoreLines } from '@Query/matchUps/exitScoreLines';
import { isAnyExit } from '@Validators/isExit';
import { heldByPlayedLine } from '@Query/matchUp/tieMatchUpScore/playedLines';
import * as decision from '@Mutate/matchUps/outcome/decide';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { matchUpsOf, positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';

import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { generateOutcomeFromScoreString } from '@Scoring/parse/outcomeFromScoreString';
import { storedGraph, storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { v1Writes } from '@Tests/testHarness/outcome/directionCounter';
import { TOPICS } from '@Tests/testHarness/outcome/directionFixtures';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import { canonicalJson } from '@Tools/canonicalJson';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { createSeededRandom } from '@Tools/prng';
import { setClock } from '@Tools/clock';

// constants and types

import { MISSING_ASSIGNMENTS } from '@Constants/errorConditionConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { MatchUp, Tournament } from '@Types/tournamentTypes';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { TEAM } from '@Constants/eventConstants';
import {
  COMPASS,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  ROUND_ROBIN,
  ROUND_ROBIN_WITH_PLAYOFF,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';
import {
  BYE,
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
  IN_PROGRESS,
} from '@Constants/matchUpStatusConstants';

const { DOMINANT_DUO, LAVER_CUP, USTA_COLLEGE } = tieFormatConstants;

// counts v1's matchUp writes on the stored record (`directionCounter.ts`: a write to a recorded call's copy is not one)
vi.mock('@Mutate/matchUps/matchUpStatus/setMatchUpState', async (importOriginal) => {
  const actual: any = await importOriginal();
  const { v1Writes } = await import('@Tests/testHarness/outcome/directionCounter');
  return {
    ...actual,
    setMatchUpState: (...args: any[]) => {
      v1Writes.count += 1;
      return actual.setMatchUpState(...args);
    },
  };
});

// every recording asked for, and whether it was made
const recorder = vi.hoisted(() => ({ asked: 0, made: 0 }));
vi.mock('@Mutate/matchUps/outcome/plan/recordedCall', async (original) => {
  const actual = await original<typeof import('@Mutate/matchUps/outcome/plan/recordedCall')>();
  const recordWholeCall: typeof actual.recordWholeCall = (args) => {
    recorder.asked += 1;
    const recorded = actual.recordWholeCall(args);
    if (recorded) recorder.made += 1;
    return recorded;
  };
  return { ...actual, recordWholeCall };
});

/**
 * RECORDED, THE WHOLE CALL, FOR A TEAM DUAL OR LINE (batch 4b). The scenarios the planners abstain from, each with its
 * reason, are in `ownedTeamLineWrites.test.ts`. Here: what a recorded dual and its lines leave when they are written
 * together, call after call; the stamps a recorded line tells the call's ledger of; and what is still v1's.
 */

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  setClock();
});

const won = (winningSide: number, scoreString = '6-1 6-1') =>
  generateOutcomeFromScoreString({ scoreString, winningSide }).outcome;

type Call = { matchUpId: string; outcome: Record<string, unknown>; params?: Record<string, unknown> };

/** a TEAM draw under v1, its line-ups attached unless `bare` */
function generate(
  drawProfile: Record<string, unknown>,
  { bare, nonRandom = 1 }: { bare?: true; nonRandom?: number } = {},
) {
  setClock('2026-10-25T00:00:00.000Z');
  setSubscriptions({ subscriptions: {} });
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ eventType: TEAM, ...drawProfile, drawId: 'd' }],
    setState: true,
    nonRandom,
  });
  if (bare) return;
  expect(generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId: 'd' }).success).toEqual(
    true,
  );
}

const stored = () => structuredClone(tournamentEngine.getTournament().tournamentRecord) as Tournament;

const duals = () =>
  tournamentEngine.allDrawMatchUps({ drawId: 'd', inContext: true }).matchUps.filter((m: any) => m.tieMatchUps);

const singles = (dual: any) => dual.tieMatchUps.filter((line: any) => line.matchUpType === 'SINGLES');

/** the calls from a copy of `prepared`, each its own engine call, or all in one (`queued`) */
function play(prepared: Tournament, calls: Call[], queued = false) {
  setSubscriptions({ subscriptions: {} });
  tournamentEngine.setState(structuredClone(prepared));
  deleteNotices();
  const notices: string[] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      TOPICS.map((topic) => [
        topic,
        (payloads: any[]) => payloads.forEach((payload) => notices.push(`${topic} ${canonicalJson(payload)}`)),
      ]),
    ),
  });

  setClock('2026-10-25T00:01:00.000Z');
  v1Writes.count = 0;
  recorder.asked = 0;
  recorder.made = 0;
  const methods = calls.map(({ matchUpId, outcome, params }) => ({
    params: { drawId: 'd', matchUpId, outcome: structuredClone(outcome), ...params },
    method: 'setMatchUpStatus',
  }));
  const results = queued
    ? [tournamentEngine.executionQueue(methods)]
    : methods.map(({ params }) => tournamentEngine.setMatchUpStatus(params));
  // v1's `stack` names its own functions: not compared, as nowhere else
  const returned = results.map(({ stack: _stack, ...result }: any) => {
    for (const each of result.results ?? []) delete each.stack;
    return result;
  });
  return {
    record: canonicalJson(tournamentEngine.getTournament().tournamentRecord),
    // the stored record and the results object for object: a result can hold objects of the record
    graph: storedGraph(queued ? undefined : returned),
    results: canonicalJson(returned),
    succeeded: !!returned[0]?.success,
    v1Writes: v1Writes.count,
    asked: recorder.asked,
    made: recorder.made,
    notices,
  };
}

describe('a recorded line tells the ledger of its own stamp', () => {
  // The first call clears the dual's only line result and returns the dual to unplayed. The second, in the same engine
  // call, scores that line again: a stamp is once per entity per engine call, so the line keeps the first one.
  it('one engine call writing a line twice stamps it once', () => {
    generate({ drawSize: 4, drawType: SINGLE_ELIMINATION, tieFormat: resolveTieFormat(USTA_COLLEGE) });
    const line = singles(duals()[0])[0];
    expect(
      tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId: line.matchUpId, outcome: won(1) }).success,
    ).toEqual(true);
    const prepared = stored();
    const calls: Call[] = [
      { matchUpId: line.matchUpId, outcome: { matchUpStatus: TO_BE_PLAYED } },
      { matchUpId: line.matchUpId, outcome: won(2) },
    ];
    const v1 = play(prepared, calls, true);
    expect(JSON.parse(v1.results)[0].results.map((result: any) => result.success)).toEqual([true, true]);
    {
      const actual = play(prepared, calls, true);
      expect([actual.asked, actual.made]).toEqual([0, 0]);
      expect(actual.v1Writes).toEqual(0);
      expect(actual.results).toEqual(v1.results);
      expect(actual.record).toEqual(v1.record);
      expect(actual.notices).toEqual(v1.notices);
      expect(actual.graph).toEqual(v1.graph);
    }
  });
});

/**
 * v1 returns a line's call its dual's tally (`tieMatchUpResult`). Where the dual's tieFormat declares its score
 * REPORTED, nothing is derived from the lines: the tally returned is the dual's own stored score, which stays as it is.
 */
describe('a line returns the score of a dual whose score is reported', () => {
  // the stored dual itself, not the copy a query returns
  const storedDual = (matchUpId: string) =>
    matchUpsOf(storedRecord().events?.[0].drawDefinitions?.[0].structures?.[0])?.find(
      (matchUp) => matchUp.matchUpId === matchUpId,
    ) as MatchUp;

  it('a line of a dual whose tieFormat declares its score REPORTED', () => {
    generate({ drawSize: 4, drawType: SINGLE_ELIMINATION, tieFormat: resolveTieFormat(USTA_COLLEGE) });
    const dual = duals()[0];
    const [first, second] = singles(dual);
    const { matchUpId } = dual;
    expect(
      tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId: first.matchUpId, outcome: won(1) }).success,
    ).toEqual(true);
    const prepared = stored();
    const reported = matchUpsOf(prepared.events?.[0].drawDefinitions?.[0].structures?.[0])?.find(
      (matchUp) => matchUp.matchUpId === matchUpId,
    );
    // CONTROL: the dual stores its own tieFormat (copied on at its first line), which now declares a reported score
    expect(!!reported?.tieFormat).toEqual(true);
    Object.assign(reported?.tieFormat ?? {}, { scoreSource: 'REPORTED' });

    const calls: Call[] = [{ matchUpId: second.matchUpId, outcome: won(2) }];
    {
      tournamentEngine.setState(structuredClone(prepared), false);
      const held = storedDual(matchUpId).score;
      expect(held).toBeDefined();

      setClock('2026-10-25T00:01:00.000Z');
      recorder.made = 0;
      v1Writes.count = 0;
      const result: any = tournamentEngine.setMatchUpStatus({ drawId: 'd', ...calls[0] });
      expect(result.success).toEqual(true);
      // the dual's score is the object it was, and the result holds it
      expect(storedDual(matchUpId).score).toBe(held);
      expect(result.tieMatchUpResult.score).toEqual(held);
      expect([recorder.made, v1Writes.count]).toEqual([0, 0]);
    }
    const v1 = play(prepared, calls);
    {
      const actual = play(prepared, calls);
      expect([actual.asked, actual.made]).toEqual([0, 0]);
      expect(actual.results).toEqual(v1.results);
      expect(actual.record).toEqual(v1.record);
      expect(actual.notices).toEqual(v1.notices);
      expect(actual.graph).toEqual(v1.graph);
    }
  });
});

it('plans a walkover with both teams seated and no line-up assigned', () => {
  generate({ drawSize: 4, drawType: SINGLE_ELIMINATION, tieFormat: resolveTieFormat(DOMINANT_DUO) }, { bare: true });
  const { matchUpId } = singles(duals()[0])[0];
  const prepared = stored();
  const outcome = { matchUpStatus: WALKOVER, winningSide: 1 } as const;
  const actual = play(prepared, [{ matchUpId, outcome }]);
  expect(actual.succeeded).toBe(true);
  expect([actual.asked, actual.made]).toEqual([0, 0]);
  expect(singles(duals()[0])[0]).toMatchObject(outcome);
});

describe("a TEAM call v1 refuses on the copy is not recorded, and is v1's", () => {
  // a line with no line-up assigned can be made a double exit, and the result entered over it is refused
  it('a result entered over a double exit on a line with no line-up assigned (ERR_MISSING_ASSIGNMENTS)', () => {
    generate({ drawSize: 4, drawType: SINGLE_ELIMINATION, tieFormat: resolveTieFormat(USTA_COLLEGE) }, { bare: true });
    const line = singles(duals()[0])[0];
    const doubleExit = { matchUpStatus: DOUBLE_WALKOVER };
    expect(
      tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId: line.matchUpId, outcome: doubleExit }).success,
    ).toEqual(true);
    const prepared = stored();
    const calls: Call[] = [{ matchUpId: line.matchUpId, outcome: won(1) }];
    const v1 = play(prepared, calls);
    expect(JSON.parse(v1.results)[0].error.code).toEqual(MISSING_ASSIGNMENTS.code);
    {
      const actual = play(prepared, calls);
      // asked for (the planners abstain), and not made: v1's error on the copy is v1's answer, made on the stored record
      expect([actual.asked, actual.made]).toEqual([0, 0]);
      expect(actual.v1Writes).toEqual(v1.v1Writes);
      expect(actual.results).toEqual(v1.results);
      expect(actual.record).toEqual(v1.record);
      expect(actual.notices).toEqual(v1.notices);
      expect(actual.graph).toEqual(v1.graph);
    }
  });

  it('a winner alone on a line to be played with no line-up assigned (ERR_MISSING_ASSIGNMENTS)', () => {
    const outcome = { winningSide: 1 };
    generate({ drawSize: 4, drawType: SINGLE_ELIMINATION, tieFormat: resolveTieFormat(DOMINANT_DUO) }, { bare: true });
    const line = singles(duals()[0])[0];
    const prepared = stored();
    const calls: Call[] = [{ matchUpId: line.matchUpId, outcome }];
    const v1 = play(prepared, calls);
    {
      const actual = play(prepared, calls);
      expect([actual.asked, actual.made]).toEqual([0, 0]);
      expect(JSON.parse(actual.results)[0].error.code).toEqual(MISSING_ASSIGNMENTS.code);
      expect(actual.results).toEqual(v1.results);
      expect(actual.record).toEqual(v1.record);
      expect(actual.notices).toEqual(v1.notices);
      expect(actual.graph).toEqual(v1.graph);
    }
  });

  // v1's `validToScore` lets these through: v2 answers as v1 does
  it.each([
    ['one side assigned, a single exit', { matchUpStatus: DEFAULTED, winningSide: 1 }, undefined, true],
    ['no side assigned, the scoring policy not requiring participants', { winningSide: 1 }, false, false],
  ])('%s is accepted', (_label, outcome, requireParticipantsForScoring, oneSide) => {
    generate({ drawSize: 4, drawType: SINGLE_ELIMINATION, tieFormat: resolveTieFormat(DOMINANT_DUO) }, { bare: true });
    if (requireParticipantsForScoring === false)
      tournamentEngine.attachPolicies({
        policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } },
      });
    const dual = duals()[0];
    const line = singles(dual)[0];
    if (oneSide) {
      const [individualParticipantId] = dual.sides[0].participant.individualParticipantIds;
      expect(
        tournamentEngine.assignTieMatchUpParticipantId({
          participantId: individualParticipantId,
          tieMatchUpId: line.matchUpId,
          drawId: 'd',
        }).success,
      ).toEqual(true);
    }
    const prepared = stored();
    const calls: Call[] = [{ matchUpId: line.matchUpId, outcome }];
    const v1 = play(prepared, calls);
    expect(JSON.parse(v1.results)[0].success).toEqual(true);
    {
      const actual = play(prepared, calls);
      expect(actual.results).toEqual(v1.results);
      expect(actual.record).toEqual(v1.record);
      expect(actual.notices).toEqual(v1.notices);
      expect(actual.graph).toEqual(v1.graph);
    }
  });
});

// Keep the historical corpus title. Both exits now take the native
// line path. The dual keeps its own winner and everything that winner earned.
describe("a line's double exit on a dual decided by its own call is recorded, and the dual keeps its winner", () => {
  const nextDual = (record: string, matchUpId: string) =>
    JSON.parse(record).events[0].drawDefinitions[0].structures[0].matchUps.find(
      (matchUp: MatchUp) => matchUp.matchUpId === matchUpId,
    );

  it.each([
    [DOUBLE_DEFAULT, { matchUpStatus: DEFAULTED, winningSide: 2 }],
    [DOUBLE_WALKOVER, { matchUpStatus: DEFAULTED, winningSide: 2 }],
    [DOUBLE_WALKOVER, { matchUpStatus: WALKOVER, winningSide: 1 }],
    [DOUBLE_DEFAULT, { winningSide: 2 }],
  ])('a line %s on a dual decided by %j', (matchUpStatus, decided) => {
    generate({ drawSize: 4, drawType: SINGLE_ELIMINATION, tieFormat: resolveTieFormat(DOMINANT_DUO) });
    const dual = duals().find((each: any) => each.roundNumber === 1);
    expect(previouslyDeclaredWinner({ drawId: 'd', matchUpId: dual.matchUpId, outcome: decided }).success).toEqual(
      true,
    );
    const prepared = stored();
    const calls: Call[] = [{ matchUpId: dual.tieMatchUps[0].matchUpId, outcome: { matchUpStatus } }];
    const v1 = play(prepared, calls);
    expect(JSON.parse(v1.results)[0].success).toEqual(true);
    {
      const actual = play(prepared, calls);
      expect([actual.asked, actual.made, actual.v1Writes]).toEqual([0, 0, 0]);
      expect(actual.results).toEqual(v1.results);
      expect(actual.record).toEqual(v1.record);
      expect(actual.notices).toEqual(v1.notices);
      expect(actual.graph).toEqual(v1.graph);
      // the dual keeps its winner, and that winner stands in the next dual
      expect(nextDual(actual.record, dual.matchUpId).winningSide).toEqual(decided.winningSide);
      expect(nextDual(actual.record, dual.matchUpId).disableAutoCalc).toBeFalsy();
      expect((nextDual(actual.record, dual.winnerMatchUpId).drawPositions ?? []).filter(Boolean).length).toEqual(1);
    }
  });

  // the next dual holds the exit a neighbouring dual's own double exit produced there, awarded to this dual's winner:
  // the dual keeps its winner (class 4), so the award stands
  it("a line's double exit on a dual decided by its own call, its winner awarded a produced exit in the next dual", () => {
    generate({ drawSize: 8, drawType: SINGLE_ELIMINATION, tieFormat: resolveTieFormat(USTA_COLLEGE) });
    const [, , third, fourth] = duals().filter((each: any) => each.roundNumber === 1);
    for (const [matchUpId, outcome] of [
      [third.matchUpId, { matchUpStatus: DOUBLE_DEFAULT }],
      [fourth.matchUpId, { winningSide: 2 }],
    ] as const)
      expect(previouslyDeclaredWinner({ drawId: 'd', matchUpId, outcome }).success).toEqual(true);
    const prepared = stored();
    const calls: Call[] = [{ matchUpId: fourth.tieMatchUps[5].matchUpId, outcome: { matchUpStatus: DOUBLE_WALKOVER } }];
    const v1 = play(prepared, calls);
    expect(JSON.parse(v1.results)[0].success).toEqual(true);
    expect(nextDual(v1.record, fourth.matchUpId).winningSide).toEqual(2);
    expect(nextDual(v1.record, fourth.matchUpId).disableAutoCalc).toBeFalsy();
    expect((nextDual(v1.record, fourth.winnerMatchUpId).drawPositions ?? []).filter(Boolean).length).toEqual(1);
    {
      const actual = play(prepared, calls);
      expect([actual.asked, actual.made, actual.v1Writes]).toEqual([0, 0, 0]);
      expect(actual.results).toEqual(v1.results);
      expect(actual.record).toEqual(v1.record);
      expect(actual.notices).toEqual(v1.notices);
      expect(actual.graph).toEqual(v1.graph);
    }
  });
});

/**
 * A SEEDED WALK. Calls on duals and on lines, one after another: scores, bare winners, clears, single and double
 * exits, retirements, auto-calc switched off and on, exits carried or not. Each call is played twice from the same
 * stored record. Compare the results, notices and stored object graph on every call that asks for a recording.
 * Keep comparing lines under manual scoring when the planner takes them directly.
 */
const WALKS: [string, Record<string, unknown>, number][] = [
  ['SINGLE_ELIMINATION 8, USTA_COLLEGE', { drawSize: 8, tieFormat: resolveTieFormat(USTA_COLLEGE) }, 1],
  [
    'SINGLE_ELIMINATION 8 of 7, LAVER_CUP',
    { drawSize: 8, participantsCount: 7, tieFormat: resolveTieFormat(LAVER_CUP) },
    2,
  ],
  ['ROUND_ROBIN 4, USTA_COLLEGE', { drawSize: 4, drawType: ROUND_ROBIN, tieFormat: resolveTieFormat(USTA_COLLEGE) }, 3],
  [
    'ROUND_ROBIN_WITH_PLAYOFF 8',
    { drawSize: 8, drawType: ROUND_ROBIN_WITH_PLAYOFF, tieFormat: resolveTieFormat(DOMINANT_DUO) },
    4,
  ],
  [
    'FEED_IN_CHAMPIONSHIP 8',
    { drawSize: 8, drawType: FEED_IN_CHAMPIONSHIP, tieFormat: resolveTieFormat(DOMINANT_DUO) },
    5,
  ],
  [
    'FIRST_MATCH_LOSER_CONSOLATION 8 of 6',
    {
      drawSize: 8,
      participantsCount: 6,
      drawType: FIRST_MATCH_LOSER_CONSOLATION,
      tieFormat: resolveTieFormat(DOMINANT_DUO),
    },
    6,
  ],
  ['COMPASS 8', { drawSize: 8, drawType: COMPASS, tieFormat: resolveTieFormat(DOMINANT_DUO) }, 7],
  ['DOUBLE_ELIMINATION 8', { drawSize: 8, drawType: DOUBLE_ELIMINATION, tieFormat: resolveTieFormat(DOMINANT_DUO) }, 8],
];

const CLEARED = { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } };
reportOfferedActions(import.meta.url);

/** the walk's next call, on the draw as it stands */
function nextCall(random: () => number): Call & { manualLine?: boolean; byeClear?: boolean; exitLineClear?: boolean } {
  const pick = <T>(items: T[]) => items[Math.floor(random() * items.length)];
  const side = pick([1, 2]);
  const all = duals();
  const structureNames = [...new Set(all.map((dual: any) => dual.structureName))];
  const structureName = pick(structureNames);
  const dual: any = pick(all.filter((each: any) => each.structureName === structureName));
  const carried = random() < 0.4 ? { propagateExitStatus: true } : {};
  const exits = [
    { matchUpStatus: WALKOVER, winningSide: side },
    { matchUpStatus: DEFAULTED, winningSide: side },
    { matchUpStatus: DOUBLE_WALKOVER },
    { matchUpStatus: DOUBLE_DEFAULT },
    { ...won(side, '6-1 2-1'), matchUpStatus: RETIRED },
  ];
  if (random() < 0.55) {
    const outcome = pick([won(side), won(side), won(side), won(side), { winningSide: side }, CLEARED, ...exits]);
    const manualLine = !!(dual.disableAutoCalc ?? dual._disableAutoCalc);
    const byeClear = dual.matchUpStatus === BYE && outcome === CLEARED;
    return { matchUpId: pick<any>(dual.tieMatchUps).matchUpId, outcome, params: carried, manualLine, byeClear };
  }
  const outcome = pick([
    { winningSide: side },
    { winningSide: side },
    CLEARED,
    { matchUpStatus: TO_BE_PLAYED },
    ...exits,
  ]);
  const flags = pick([
    {},
    {},
    {},
    { disableAutoCalc: true },
    { enableAutoCalc: true },
    { allowChangePropagation: true },
  ]);
  // Keep one call per step. A match scored from its lines gets a line
  // result. An explicit or standing manual decision stays on the dual.
  if (!('matchUpStatus' in outcome) && !flags.disableAutoCalc && !(dual.disableAutoCalc ?? dual._disableAutoCalc)) {
    const line =
      dual.tieMatchUps.find((m: MatchUp) => m.matchUpStatus === TO_BE_PLAYED) ??
      dual.tieMatchUps.find((m: MatchUp) => m.winningSide !== side) ??
      dual.tieMatchUps[0];
    return { matchUpId: line.matchUpId, outcome, params: { ...carried, ...flags } };
  }
  const byeClear = dual.matchUpStatus === BYE && 'matchUpStatus' in outcome && outcome.matchUpStatus === TO_BE_PLAYED;
  // a clear that takes a line's double exit with it
  const exitLineClear =
    'matchUpStatus' in outcome &&
    outcome.matchUpStatus === TO_BE_PLAYED &&
    dual.tieMatchUps.some((line: any) => [DOUBLE_WALKOVER, DOUBLE_DEFAULT].includes(line.matchUpStatus));
  return { matchUpId: dual.matchUpId, outcome, params: { ...carried, ...flags }, byeClear, exitLineClear };
}

/** the walk's next call that its matchUp offers, with the outcome the action gave; proposed up to four times */
function offeredCall(random: () => number) {
  for (let proposal = 0; proposal < 4; proposal += 1) {
    const call = nextCall(random);
    const { matchUpId, outcome, params } = call;
    const offered = takeOfferedResult({ drawId: 'd', matchUpId, outcome, ...params });
    if (offered) return { ...call, outcome: offered.params.outcome as Call['outcome'] };
  }
  return undefined;
}

const blank = (value: any): boolean =>
  value === undefined ||
  value === null ||
  value === '' ||
  (typeof value === 'object' && Object.values(value).every(blank));

/** the seats of a stored draw, and each match's positions, status, winner, score, line-ups and exit receipts */
function standing(record: string) {
  const rows: Record<string, unknown> = {};
  const visit = (value: any) => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) return value.forEach(visit);
    if (value.structureId && value.positionAssignments)
      rows[value.structureId] = value.positionAssignments.map((seat: any) => [
        seat.drawPosition,
        seat.participantId ?? null,
        !!seat.bye,
      ]);
    if (value.matchUpId) {
      const score = blank(value.score) ? null : value.score;
      // the older writer can leave a team match with points to be played
      const matchUpStatus =
        value.tieMatchUps && score && value.matchUpStatus === TO_BE_PLAYED ? IN_PROGRESS : value.matchUpStatus;
      const lineUps = (value.sides ?? [])
        .filter((side: any) => side.lineUp)
        .map((side: any) => [side.sideNumber, side.lineUp]);
      const receipts = blank(value.sideExitProvenance) ? null : value.sideExitProvenance;
      rows[value.matchUpId] = [
        matchUpStatus,
        value.winningSide ?? null,
        value.drawPositions ?? null,
        score,
        lineUps,
        receipts,
      ];
    }
    for (const key of ['events', 'drawDefinitions', 'structures', 'matchUps', 'tieMatchUps']) visit(value[key]);
  };
  visit(JSON.parse(record));
  return rows;
}

/** the call written by the older writer alone, whatever the planner makes of it */
function playOlder(prepared: Tournament, call: Call) {
  const planner = vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({});
  try {
    return play(prepared, [call]);
  } finally {
    planner.mockRestore();
  }
}

it('refuses a clear with missing assignments under a manually scored default before writing', () => {
  generate({ drawSize: 4, drawType: SINGLE_ELIMINATION, tieFormat: resolveTieFormat(DOMINANT_DUO) }, { bare: true });
  const team = duals().find((m: any) => m.roundNumber === 1);
  const entered = tournamentEngine.setMatchUpStatus({
    drawId: 'd',
    matchUpId: team.matchUpId,
    disableAutoCalc: true,
    outcome: { matchUpStatus: DEFAULTED, winningSide: 1 },
  });
  expect(entered.success).toBe(true);
  const prepared = stored();
  const call = { matchUpId: singles(team)[0].matchUpId, outcome: CLEARED };
  const result = play(prepared, [call]);
  expect(JSON.parse(result.results)[0].error?.code).toBe(MISSING_ASSIGNMENTS.code);
  expect(result.record).toBe(canonicalJson(prepared));
  expect(result.notices).toEqual([]);
  expect(result.v1Writes).toBe(0);
  expect(result.asked).toBe(0);
});

// A retained player may have been assigned to singles and doubles in either order.
// Compare by collection while preserving every player, position and assignment.
function byCollection(record: string) {
  const ordered = JSON.parse(record, (key, value) =>
    key === 'collectionAssignments' && Array.isArray(value)
      ? value.sort((a, b) => a.collectionId.localeCompare(b.collectionId))
      : value,
  );
  return standing(JSON.stringify(ordered));
}

// The older writer released the receipt on a deciding line with propagation on.
// The team clear now owns that release. Replay just the wins in a fresh draw.
it('withdraws the pending default only on the team clear', () => {
  generate({ drawSize: 8, drawType: FEED_IN_CHAMPIONSHIP, tieFormat: resolveTieFormat(DOMINANT_DUO) });
  const fresh = stored();
  const opener = duals().find((m: any) => m.roundNumber === 1 && m.loserMatchUpId);
  const { matchUpId, loserMatchUpId } = opener;
  const source = () => duals().find((m: any) => m.matchUpId === matchUpId);
  const receiver = () => duals().find((m: any) => m.matchUpId === loserMatchUpId);
  const first = { matchUpId: singles(opener)[0].matchUpId, outcome: won(1) };
  const second = {
    matchUpId: opener.tieMatchUps.find((m: any) => m.matchUpType === 'DOUBLES').matchUpId,
    outcome: { winningSide: 1 },
    params: { propagateExitStatus: true },
  };
  const exit = {
    matchUpId,
    outcome: { matchUpStatus: DEFAULTED, winningSide: 1 },
    params: { propagateExitStatus: true },
  };
  expect(play(fresh, [exit]).succeeded).toBe(true);
  const defaulted = stored();
  const receipt = structuredClone(receiver().sideExitProvenance);
  expect(receipt).toBeDefined();
  expect(playOlder(defaulted, first).succeeded).toBe(true);
  expect(receiver().sideExitProvenance).toStrictEqual(receipt);
  const partial = play(defaulted, [first]);
  expect([partial.succeeded, partial.made, partial.v1Writes]).toEqual([true, 0, 0]);
  expect(receiver().sideExitProvenance).toStrictEqual(receipt);
  const beforeDecision = stored();
  expect(playOlder(beforeDecision, second).succeeded).toBe(true);
  expect(source().matchUpStatus).toBe(COMPLETED);
  expect(receiver().sideExitProvenance).toBeUndefined();
  const held = play(beforeDecision, [second]);
  expect([held.succeeded, held.made, held.v1Writes]).toEqual([true, 0, 0]);
  expect(source()).toMatchObject({ matchUpStatus: DEFAULTED, winningSide: 1 });
  expect(receiver().sideExitProvenance).toStrictEqual(receipt);
  const released = play(stored(), [{ matchUpId, outcome: { matchUpStatus: TO_BE_PLAYED } }]);
  expect([released.succeeded, released.made, released.v1Writes]).toEqual([true, 0, 0]);
  expect(receiver().sideExitProvenance).toBeUndefined();
  const replay = play(fresh, [first, second]);
  expect([replay.succeeded, replay.made, replay.v1Writes]).toEqual([true, 0, 0]);
  expect(source().matchUpStatus).toBe(COMPLETED);
  expect(byCollection(released.record)).toStrictEqual(byCollection(replay.record));
});

// Read every group after each call, including the groups the call did not touch.
// Check the tally again with uncounted lines replaced by unplayed places.
function checkStandings(record: Tournament, step: number) {
  const groups = record.events?.[0].drawDefinitions?.[0].structures?.flatMap(
    (container) =>
      structuresOf(container)?.map((group) => ({
        group,
        matchUpFormat: group.matchUpFormat ?? container.matchUpFormat,
      })) ?? [],
  );
  if (!groups?.length) return;
  const matches = duals();
  const counts = (tally: any) =>
    [
      tally?.matchUpsWon,
      tally?.matchUpsLost,
      tally?.matchUpsDrawn,
      tally?.tieSinglesWon,
      tally?.tieSinglesLost,
      tally?.tieDoublesWon,
      tally?.tieDoublesLost,
      tally?.tieMatchUpsWon,
      tally?.tieMatchUpsLost,
      tally?.setsWon,
      tally?.setsLost,
      tally?.gamesWon,
      tally?.gamesLost,
      tally?.walkovers,
      tally?.defaults,
    ].map((n) => n ?? 0);
  for (const { group, matchUpFormat } of groups) {
    const teams = matches.filter((team: any) => matchUpsOf(group)?.some((m) => m.matchUpId === team.matchUpId));
    if (!teams.length) continue;
    const seats = positionAssignmentsOf(group) ?? [];
    expect(seats.length).toBeGreaterThan(0);
    const tally = (matchUps: any[]) => {
      const result = tournamentEngine.getParticipantResults({ matchUps, matchUpFormat });
      expect(result.error).toBeUndefined();
      return seats.map(({ participantId }) => counts(participantId && result.participantResults[participantId]));
    };
    const standing = teams.map((team: any) => {
      if (!isAnyExit(team.matchUpStatus) || team.disableAutoCalc || team._disableAutoCalc) return team;
      const ids = exitScoreLines(team);
      const played = team.matchUpStatus !== WALKOVER && team.score?.sets?.length;
      const tieMatchUps = team.tieMatchUps.map((line: MatchUp) =>
        played && (!ids || ids.includes(line.matchUpId))
          ? line
          : { ...line, matchUpStatus: TO_BE_PLAYED, score: undefined, winningSide: undefined },
      );
      return { ...team, tieMatchUps, _exitScoreLines: undefined, extensions: undefined };
    });
    const context = `step ${step}, group ${group.structureId}`;
    const fresh = tally(teams);
    expect(
      seats.map((seat) => counts(seat.tally)),
      context,
    ).toEqual(fresh);
    expect(tally(standing), context).toEqual(fresh);
  }
}

// Each walk is played three times per step: about 4s alone, and 16-31s under CI's coverage instrumentation, where
// the default 30s limit timed one out with nothing wrong. The walk's length is what it tests; its limit is set to fit.
const WALK_TIMEOUT = 120_000;
const FLOOR = 10;

function rememberScore(scored: Map<string, Call>, call: Call, succeeded: boolean) {
  if (succeeded && call.outcome.score && call.outcome.matchUpStatus !== TO_BE_PLAYED) {
    scored.set(call.matchUpId, call);
  }
}

// A scored line can later be defaulted on both sides. Its points and the
// double default arrived on separate calls, and must be replayed that way.
function standingLines(team: HydratedMatchUp, scored: Map<string, Call>, target = team): Call[] {
  const lines = defined(team.tieMatchUps);
  const places = defined(target.tieMatchUps);
  const seat = (m: MatchUp) => [m.collectionId, m.collectionPosition];
  expect(places.map(seat)).toEqual(lines.map(seat));
  return lines.flatMap(({ matchUpId: original, matchUpStatus, winningSide, score }, index) => {
    if (matchUpStatus === TO_BE_PLAYED) return [];
    const { matchUpId } = places[index];
    if (matchUpStatus === DOUBLE_DEFAULT && score) {
      const prior = defined(scored.get(original));
      return [
        { matchUpId, outcome: prior.outcome },
        { matchUpId, outcome: { matchUpStatus } },
      ];
    }
    return [{ matchUpId, outcome: { matchUpStatus, winningSide, score } }];
  });
}

// A walkover entered on a single occupied seat still stands after the
// other team arrives. Replay that call between the two sets of lines to
// keep the receipt as well as both teams and their line-ups.
function standingFeeds(before: HydratedMatchUp, teams: HydratedMatchUp[], scored: Map<string, Call>, source: Call[]) {
  const receiver = defined(teams.find((m) => m.matchUpId === before.winnerMatchUpId));
  const other = teams.find((m) => m.matchUpId !== before.matchUpId && m.winnerMatchUpId === receiver.matchUpId);
  const neighbour = other?.winningSide ? standingLines(other, scored) : [];
  const { matchUpId, matchUpStatus, winningSide } = receiver;
  if (!isRecordedHere(receiver)) return [...source, ...neighbour];
  const exit = { matchUpId, outcome: { matchUpStatus, winningSide }, params: { propagateExitStatus: true } };
  const arrived = defined(receiver.sides?.find((side) => side.sideNumber !== winningSide)?.participantId);
  const sourceFirst = before.sides?.some((side) => side.participantId === arrived);
  return sourceFirst ? [...source, exit, ...neighbour] : [...neighbour, exit, ...source];
}

function checkAutomaticClear(
  initial: Tournament,
  before: HydratedMatchUp,
  teams: HydratedMatchUp[],
  scored: Map<string, Call>,
  actual: ReturnType<typeof play>,
  step: number,
  context: string,
) {
  const result = ({ matchUpStatus, winningSide, score }: MatchUp) => ({ matchUpStatus, winningSide, score });
  const current = defined<HydratedMatchUp>(duals().find((m: MatchUp) => m.matchUpId === before.matchUpId));
  const lines = defined(before.tieMatchUps);
  expect(current.tieMatchUps?.map(result), context).toStrictEqual(lines.map(result));
  expect(actual.v1Writes, context).toBe(0);

  expect(tournamentEngine.setState(structuredClone(initial)).success).toBe(true);
  // A later round has no teams yet. Use an opening match in the same
  // draw with the same line format for that tally.
  const ready: HydratedMatchUp[] = duals().filter(
    (m: HydratedMatchUp) => m.sides?.filter((side) => side.participantId).length === 2,
  );
  const target = defined(ready.find((m) => m.matchUpId === before.matchUpId) ?? ready[0]);
  const source = standingLines(before, scored, target);
  const calls = current.winningSide && before.winnerMatchUpId ? standingFeeds(before, teams, scored, source) : source;
  const replay = play(initial, calls);
  expect(JSON.parse(replay.results), context).toMatchObject(calls.map(() => ({ success: true })));
  checkStandings(stored(), step);
  const fresh = defined<HydratedMatchUp>(duals().find((m: MatchUp) => m.matchUpId === target.matchUpId));
  expect(current.disableAutoCalc, context).toBe(fresh.disableAutoCalc);
  expect(current.tieMatchUps?.map(result), context).toStrictEqual(fresh.tieMatchUps?.map(result));
  expect(result(current), context).toStrictEqual(result(fresh));
  if (current.winningSide && before.winnerMatchUpId) {
    expect(target.matchUpId, context).toBe(before.matchUpId);
    const receiver = before.winnerMatchUpId;
    const expected = byCollection(replay.record);
    const observed = byCollection(actual.record);
    const feeders = teams.filter(
      (m) => m.winnerMatchUpId === receiver && (m.matchUpId === before.matchUpId || m.winningSide),
    );
    for (const id of [receiver, ...feeders.map((m) => m.matchUpId)]) {
      expect(observed[id], context).toStrictEqual(defined(expected[id]));
    }
  }
}

describe('recorded calls and manual lines agree on a seeded walk of a TEAM draw', () => {
  it.each(WALKS)('%s', { timeout: WALK_TIMEOUT }, (label, drawProfile, seed) => {
    generate(drawProfile, { nonRandom: seed });
    const random = createSeededRandom(seed);
    const initial = stored();
    let record = initial;
    const scored = new Map<string, Call>();
    const total = { native: 0, made: 0, owned: 0, agreed: 0 };
    // Most line tallies are planned now. Longer walks still meet a few calls that are not.
    const steps = 320;
    for (let step = 0; step < steps; step++) {
      tournamentEngine.setState(structuredClone(record));
      const call = offeredCall(random);
      if (!call) continue;
      const teams: HydratedMatchUp[] = duals();
      const team = teams.find((m) => m.matchUpId === call.matchUpId);
      const once = play(record, [call]);
      rememberScore(scored, call, once.succeeded);
      const next = stored();
      checkStandings(next, step);
      const v2 = play(record, [call]);
      const prior = record;
      record = next;
      if (!v2.asked && !call.manualLine && !call.byeClear && !call.exitLineClear) continue;
      const context = `${label} step ${step}: ${JSON.stringify(call)}`;
      expect(v2.results, context).toEqual(once.results);
      expect(v2.record, context).toEqual(once.record);
      expect(v2.notices, context).toEqual(once.notices);
      expect(v2.graph, context).toEqual(once.graph);
      if (team && call.params?.enableAutoCalc && call.outcome.matchUpStatus === TO_BE_PLAYED && v2.succeeded) {
        checkAutomaticClear(initial, team, teams, scored, v2, step, context);
        total.native += 1;
        continue;
      }
      if (
        team &&
        isAnyExit(team.matchUpStatus) &&
        call.exitLineClear &&
        !team.disableAutoCalc &&
        !call.params?.disableAutoCalc &&
        v2.succeeded
      ) {
        const after = standing(v2.record);
        const before = standing(JSON.stringify(prior));
        for (const line of defined(team.tieMatchUps))
          expect(after[line.matchUpId], context).toEqual(before[line.matchUpId]);
        expect(v2.v1Writes, context).toBe(0);
        total.native += 1;
        continue;
      }
      const older = playOlder(prior, call);
      if (older.succeeded && v2.succeeded) {
        expect(standing(v2.record), context).toEqual(standing(older.record));
        total.agreed += 1;
      } else if (older.succeeded) {
        // the older writer gives a line a walkover or a default before any team is there,
        if (/ERR_MISSING_ASSIGNMENTS/.test(v2.results)) continue;
        // erases a line two teams have played, or leaves it with a team that did not play it
        expect(v2.results, context).toMatch(/ERR_RESULTS_DOWNSTREAM|ERR_UNCHANGED_CANNOT_CHANGE_WINNING_SIDE/);
        tournamentEngine.setState(structuredClone(prior));
        expect(
          duals().some((each: any) => heldByPlayedLine(each) && each.matchUpId !== call.matchUpId),
          context,
        ).toBe(true);
      }
      if (!v2.asked && v2.succeeded) {
        expect(v2.v1Writes, context).toEqual(0);
        total.native += 1;
      }
      total.made += v2.made;
      if (v2.made && !v2.v1Writes) total.owned += 1;
    }
    // Keep checking the manual lines and these clears after they move off the recorder. A walkover on a line with one
    // team there is planned as any line is, and one with no team there is refused: neither is among them any more.
    expect(total.made + total.native).toBeGreaterThanOrEqual(FLOOR);
    expect(total.owned + total.native).toBeGreaterThanOrEqual(FLOOR);
    expect(total.agreed).toBeGreaterThanOrEqual(FLOOR);
  });
});

describe.each([DEFAULTED, WALKOVER, RETIRED])('replacing a stored %s', (matchUpStatus) => {
  for (const matchUpType of ['SINGLES', 'DOUBLES']) {
    for (const winningSide of [1, 2]) {
      it.each([true, false])(`on a ${matchUpType} line with side ${winningSide} winning, decisive=%s`, (decisive) => {
        generate({ drawSize: 2, tieFormat: resolveTieFormat(DOMINANT_DUO) }, { bare: true });
        const prepared = stored();
        const dual = matchUpsOf(prepared.events![0].drawDefinitions![0].structures![0])![0];
        const line = dual.tieMatchUps!.find((m) => m.matchUpType === matchUpType)!;
        const oldWinner = 3 - winningSide;
        Object.assign(line, { matchUpStatus, winningSide: oldWinner });
        if (decisive) {
          // Split the other two points. The correction now hands a decided dual to the other side.
          dual
            .tieMatchUps!.filter((m) => m !== line)
            .forEach((m, i) => Object.assign(m, { matchUpStatus: WALKOVER, winningSide: i + 1 }));
        }
        const points = [1, 2].map((side) => Number(decisive) + Number(side === oldWinner));
        Object.assign(dual, {
          ...(decisive && { winningSide: oldWinner }),
          matchUpStatus: decisive ? 'COMPLETED' : 'IN_PROGRESS',
          score: {
            scoreStringSide1: points.join('-'),
            scoreStringSide2: [...points].reverse().join('-'),
            sets: [{ setNumber: 1, side1Score: points[0], side2Score: points[1] }],
          },
        });
        const directive = {
          method: 'setMatchUpStatus',
          params: {
            drawId: 'd',
            matchUpId: line.matchUpId,
            outcome: won(winningSide, matchUpType === 'DOUBLES' ? '8-1' : '6-1 6-1'),
          },
        };
        {
          expect(tournamentEngine.setState(structuredClone(prepared)).success).toBe(true);
          const before = canonicalJson(stored());
          const refused = tournamentEngine.executionQueue([structuredClone(directive)], false);
          expect(refused.error?.code).toBe(MISSING_ASSIGNMENTS.code);
          expect(canonicalJson(stored()) === before).toBe(true);

          // The same stored outcome and score correction, this time with both line-ups attached.
          expect(
            generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId: 'd' }).success,
          ).toBe(true);
          const accepted = tournamentEngine.executionQueue([structuredClone(directive)], false);
          expect(accepted.success).toBe(true);
          const corrected = duals()[0];
          expect(corrected.tieMatchUps.find((m) => m.matchUpId === line.matchUpId).winningSide).toBe(winningSide);
          expect(corrected.winningSide).toBe(decisive ? winningSide : undefined);
        }
      });
    }
  }
});
