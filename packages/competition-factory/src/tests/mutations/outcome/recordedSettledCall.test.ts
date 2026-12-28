import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { deleteNotices, getProvider, setSubscriptions } from '@Global/state/globalState';
import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { playCall, prepareCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { setMatchUpStatus } from '@Mutate/matchUps/matchUpStatus/setMatchUpStatus';
import { objectGraph, storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { expectStoredResult } from '@Tests/testHarness/outcome/directionFixtures';
import { v1Writes } from '@Tests/testHarness/outcome/directionCounter';
import { createSeededRandom, withRandomSource } from '@Tools/prng';
import { toBePlayed } from '@Fixtures/scoring/outcomes/toBePlayed';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { canonicalJson } from '@Tools/canonicalJson';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { setClock } from '@Tools/clock';
import { snapshot } from './clearRecord';

// constants and types
import { CONSOLATION, FIRST_MATCH_LOSER_CONSOLATION, MAIN, QUALIFYING } from '@Constants/drawDefinitionConstants';
import { MODIFY_DRAW_DEFINITION, MODIFY_MATCHUP, UPDATE_INCONTEXT_MATCHUP } from '@Constants/topicConstants';
import type { RecordedCall } from '@Tests/testHarness/outcome/recordedCallHarness';

import { BYE, COMPLETED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { RESULTS_DOWNSTREAM } from '@Constants/errorConditionConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import type { Tournament } from '@Types/tournamentTypes';
import { TEAM_MATCHUP } from '@Constants/matchUpTypes';
import { TEAM_EVENT } from '@Constants/eventConstants';

const { DOMINANT_DUO } = tieFormatConstants;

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

const recorder = vi.hoisted(() => ({ asked: 0 }));
vi.mock('@Mutate/matchUps/outcome/plan/recordedCall', async (original) => {
  const actual = await original<typeof import('@Mutate/matchUps/outcome/plan/recordedCall')>();
  const recordWholeCall: typeof actual.recordWholeCall = (...args) => {
    recorder.asked++;
    return actual.recordWholeCall(...args);
  };
  return { ...actual, recordWholeCall };
});

/** the settle runs made on a copy of the record: v1's own, inside its run, and no other */
const settle = vi.hoisted(() => ({ onCopy: 0 }));
vi.mock('@Mutate/matchUps/matchUpStatus/settleAfterWrite', async (original) => {
  const actual = await original<typeof import('@Mutate/matchUps/matchUpStatus/settleAfterWrite')>();
  const { inDraftWrites } = await import('@Global/state/withDraftWrites');
  const settleAfterWrite: typeof actual.settleAfterWrite = (args) => {
    if (inDraftWrites()) settle.onCopy += 1;
    return actual.settleAfterWrite(args);
  };
  return { ...actual, settleAfterWrite };
});

/**
 * A WHOLE-CALL RECORDING IS V1'S WRITE AS IT STANDS (`outcome/plan.ts` `recordedWhole`, `asWritten`).
 *
 * A recording holds everything v1 wrote for the call on a copy, its settle passes among it. A has-work predicate that
 * still finds work on what it leaves is describing what v1 leaves on the stored record too: the next call's settle
 * meets it there either way. So the recording is kept, no predicate is asked of it, and v1 never writes the stored
 * record for the call. The settle passes run once, inside v1's run on the copy.
 *
 * The rows:
 *
 * - `reconcileLinkAdvancements` finds work the pass does not have. No call leaves that state any more (a qualifier's
 *   clear held back by play in MAIN is refused), so it is covered on a PLANTED record: the stored record is edited to
 *   leave a qualifier in MAIN from a qualifying final with no result, and a legal call is then made on it.
 */

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  deleteNotices();
  setClock();
});

const matchUps = () => tournamentEngine.allDrawMatchUps({ drawId: 'd', inContext: true }).matchUps as any[];
const won = (winningSide: number, scoreString = '6-1 6-1') =>
  mocksEngine.generateOutcomeFromScoreString({ scoreString, winningSide }).outcome;
const score = (params: Record<string, unknown>) =>
  expect(tournamentEngine.setMatchUpStatus({ drawId: 'd', ...params }).success, JSON.stringify(params)).toEqual(true);

/** the checker and the invariants, by issue: the planted rows read the planted inconsistency here, and nothing else */
const issues = () => [
  ...((tournamentEngine.getStructureInconsistencies({ drawId: 'd' }) as any).inconsistencies ?? []).map(
    (issue: any) => issue.issueType,
  ),
  ...getInvariantViolations({
    drawDefinition: (tournamentEngine.getEvent({ drawId: 'd' }) as any).drawDefinition,
    matchUps: matchUps(),
  }).map((issue) => issue.rule),
];

/**
 * a qualifier placed in the main draw has played there; returns the qualifying final that placed them, and the other.
 * With `placeOther` the other qualifying final is cleared and re-scored too, so its qualifier is placed in MAIN as well
 */
function qualifierPlayedInMain(placeOther = false) {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        qualifyingProfiles: [{ roundTarget: 1, structureProfiles: [{ drawSize: 8, qualifyingPositions: 2 }] }],
        drawSize: 16,
        drawId: 'd',
      },
    ],
    nonRandom: 1,
    setState: true,
  });
  const { drawDefinition } = tournamentEngine.getEvent({ drawId: 'd' });
  const { structureId } = drawDefinition.structures.find(({ stage }: any) => stage === QUALIFYING);
  for (;;) {
    const ready = matchUps().filter((matchUp) => matchUp.structureId === structureId && matchUp.readyToScore);
    if (!ready.length) break;
    for (const { matchUpId } of ready) score({ matchUpId, outcome: won(1) });
  }
  const [matchUpId, otherId] = matchUps()
    .filter((m) => m.structureId === structureId && m.finishingRound === 1 && m.matchUpStatus === COMPLETED)
    .map((m) => m.matchUpId);
  const place = (id: string) => {
    score({ matchUpId: id, outcome: structuredClone(toBePlayed) });
    score({
      policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { autoPlaceQualifiers: true } },
      outcome: won(1, '6-2 6-2'),
      matchUpId: id,
    });
    expect(issues()).toEqual([]);
  };
  place(matchUpId);
  if (placeOther) place(otherId);
  const placed = matchUps().find((m) => m.matchUpId === matchUpId);
  const qualifier = placed.sides.find((side: any) => side.sideNumber === placed.winningSide).participantId;
  const main = matchUps().find(
    (m) => m.stage === MAIN && m.sides.some((side: any) => side.participantId === qualifier),
  );
  expect(main.readyToScore).toEqual(true);
  score({ matchUpId: main.matchUpId, outcome: won(1) });
  expect(issues()).toEqual([]);
  return { matchUpId, otherId, qualifier };
}

const PLANTED_ISSUES = ['ADVANCED_ACROSS_LINK_FROM_UNDECIDED'];

const removal = (matchUpId: string) => ({
  policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { autoRemoveQualifiers: true } },
  outcome: structuredClone(toBePlayed),
  drawId: 'd',
  matchUpId,
});

/** a qualifier placed in the main draw has played there; the qualifying final that placed them is cleared */
function qualifierHeldBack() {
  return removal(qualifierPlayedInMain().matchUpId);
}

/**
 * PLANTED, NOT A RECORDED STATE (`link`). As `qualifierHeldBack`, then the stored record is edited: the qualifying final
 * that placed the qualifier loses its result, and the qualifier stays in MAIN past the result they played there, an
 * unearned advancement across the link that `reconcileLinkAdvancements` cannot release. No call leaves this; the clear
 * that once did is refused. The call is the other qualifying final cleared, its own qualifier (placed, not yet played)
 * taken back out: legal, and a recording on which the pass's predicate still finds the planted advancement
 */
function plantedHeldBack() {
  // the qualifiers' MAIN seats are drawn at random (`placeQualifier`): seeded, so the plant is the same draw every run
  const { matchUpId, otherId, qualifier } = withRandomSource(createSeededRandom(1), () => qualifierPlayedInMain(true));
  const tournamentRecord: any = tournamentEngine.getTournament().tournamentRecord;
  const stored = tournamentRecord.events[0].drawDefinitions[0].structures
    .flatMap((structure: any) => structure.matchUps ?? [])
    .find((matchUp: any) => matchUp.matchUpId === matchUpId);
  stored.matchUpStatus = TO_BE_PLAYED;
  delete stored.winningSide;
  delete stored.score;
  expect(tournamentEngine.setState(tournamentRecord).success).toEqual(true);
  // CONTROL: the plant reads as what it is, and breaks no invariant: the qualifier across the link from a final with
  // no result, in the MAIN matchUp they played (and lost, in this seeded draw)
  expect(issues()).toEqual(PLANTED_ISSUES);
  const across = (tournamentEngine.getStructureInconsistencies({ drawId: 'd' }) as any).inconsistencies;
  expect(across.map((issue: any) => [issue.participantId, issue.sourceMatchUpId])).toEqual([[qualifier, matchUpId]]);
  return removal(otherId);
}

/** `team`: a dual won by WALKOVER, its winner fed to the consolation on losing; a line of the WALKOVER dual is scored */
function walkoverDualLine() {
  const {
    eventIds: [eventId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        drawType: FIRST_MATCH_LOSER_CONSOLATION,
        tieFormat: resolveTieFormat(DOMINANT_DUO),
        eventType: TEAM_EVENT,
        drawSize: 8,
        drawId: 'd',
      },
    ],
    nonRandom: 1,
    setState: true,
  });
  expect(
    generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId: 'd', eventId }).success,
  ).toEqual(true);
  const duals = (stage: string, roundNumber: number) =>
    matchUps().filter((m) => m.matchUpType === TEAM_MATCHUP && m.stage === stage && m.roundNumber === roundNumber);
  const rubbers = (matchUpId: string) => matchUps().filter((m) => m.matchUpTieId === matchUpId);
  const rubberOutcome = (rubber: any, winningSide: number) =>
    won(winningSide, rubber.matchUpFormat.startsWith('SET3') ? '6-1 6-1' : '8-1');
  const playDual = (matchUpId: string, winningSide: number) => {
    for (const rubber of rubbers(matchUpId))
      score({ matchUpId: rubber.matchUpId, outcome: rubberOutcome(rubber, winningSide) });
  };
  const [walkoverDual, ...scored] = duals(MAIN, 1);
  score({ matchUpId: walkoverDual.matchUpId, outcome: { matchUpStatus: WALKOVER, winningSide: 1 } });
  for (const dual of scored) playDual(dual.matchUpId, 1);
  const drawPosition = walkoverDual.drawPositions[0];
  const next = duals(MAIN, 2).find((m) => m.drawPositions?.includes(drawPosition));
  const side = next.sides.find((s: any) => s.drawPosition === drawPosition);
  playDual(next.matchUpId, 3 - side.sideNumber);
  // CONTROL: the WALKOVER's winner, having lost its first played dual, stands in the consolation
  expect(duals(CONSOLATION, 2).some((m) => m.sides.some((s: any) => s.participantId === side.participantId))).toEqual(
    true,
  );
  const [line] = rubbers(walkoverDual.matchUpId);
  return { drawId: 'd', matchUpId: line.matchUpId, outcome: rubberOutcome(line, 1) };
}

// playCall fixes the scoring instant one minute after preparation. The line
// changes its own result and stamps its owners, leaving the dual decision alone.
function expectedWalkoverLine(call: RecordedCall) {
  const expected = structuredClone(call.prepared);
  const draw = expected.events![0].drawDefinitions![0];
  const main = draw.structures!.find((s) => s.stage === MAIN)!;
  const dual = matchUpsOf(main)!.find((m) => m.tieMatchUps?.some((t) => t.matchUpId === call.params.matchUpId))!;
  const line = dual.tieMatchUps!.find((m) => m.matchUpId === call.params.matchUpId)!;
  const updatedAt = '2026-10-25T00:01:00.000Z';
  const score = {
    scoreStringSide1: '8-1',
    scoreStringSide2: '1-8',
    sets: [{ setNumber: 1, side1Score: 8, side2Score: 1, winningSide: 1 }],
  };
  Object.assign(line, {
    matchUpStatus: COMPLETED,
    winningSide: 1,
    score,
    orderOfFinish: 1,
    schedule: { scoredTime: updatedAt },
    updatedAt,
  });
  dual.updatedAt = updatedAt;
  main.updatedAt = updatedAt;
  draw.updatedAt = updatedAt;
  draw.factory!.timeStamp = Date.parse(updatedAt);
  const result = {
    success: true,
    tieMatchUpResult: { success: true, score: structuredClone(dual.score) },
    context: {},
  };
  return { expected, draw, dual, line, result };
}

// Capture the actual deduplicated keys before the engine drains its buffer.
function playWithNoticeKeys(call: RecordedCall) {
  const provider = getProvider();
  const clear = provider.deleteNotices;
  const keys: [string, string | undefined][] = [];
  const spy = vi.spyOn(provider, 'deleteNotices').mockImplementation(() => {
    for (const { topic, key } of provider.getNoticeBuffer!()) keys.push([topic, key]);
    return clear();
  });
  try {
    return { ...playCall(call), keys };
  } finally {
    spy.mockRestore();
  }
}

/** PLANTED: a first-round BYE of a FIRST_MATCH_LOSER_CONSOLATION holds a result; the matchUp beside it is scored */
function besideBye(planted: boolean) {
  tournamentEngine.reset();
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: FIRST_MATCH_LOSER_CONSOLATION, participantsCount: 6, drawSize: 8, drawId: 'd' }],
    nonRandom: 80,
    setState: true,
  });
  const tournamentRecord: any = tournamentEngine.getTournament().tournamentRecord;
  const main = tournamentRecord.events[0].drawDefinitions[0].structures.find(({ stage }: any) => stage === MAIN);
  const [bye, adjacent] = main.matchUps;
  expect(bye.matchUpStatus).toEqual(BYE);
  if (planted) Object.assign(bye, { matchUpStatus: COMPLETED, winningSide: 1 });
  expect(tournamentEngine.setState(tournamentRecord).success).toEqual(true);
  return { drawId: 'd', matchUpId: adjacent.matchUpId, outcome: { winningSide: 1 } };
}

it('scoring beside a BYE removes its imported result without recording a copy', () => {
  const fresh = playCall(prepareCall(() => besideBye(false)));
  expect(fresh.result.success).toBe(true);
  const standing = snapshot().record;

  const call = prepareCall(() => besideBye(true));
  recorder.asked = 0;
  settle.onCopy = 0;
  const played = playCall(call);
  expect(played.v1Writes).toBe(0);
  expect(recorder.asked).toBe(0);
  expect(settle.onCopy).toBe(0);
  expect(played.result).toStrictEqual(fresh.result);
  expectStoredResult(played.record, String(call.params.matchUpId), call.params.outcome as Record<string, unknown>);
  assertResultNotices({ ...played, recordBefore: canonicalJson(call.prepared) });
  const main = storedRecord().events![0].drawDefinitions![0].structures!.find((s) => s.stage === MAIN)!;
  const bye = matchUpsOf(main)![0];
  expect(bye.matchUpStatus).toBe(BYE);
  expect(bye).not.toHaveProperty('winningSide');
  expect(snapshot().record).toStrictEqual(standing);
  expect(issues()).toEqual([]);
});

describe('a recording a settle predicate finds work on is kept as v1 wrote it', () => {
  // The `link` family's last recorded member: the clear is refused, and nothing is recorded, written or announced
  it('a qualifier whose removal play downstream holds back is refused, the record left as it was', () => {
    const call = prepareCall(qualifierHeldBack);
    const refused = playCall(call);
    expect(refused.result.error).toEqual(RESULTS_DOWNSTREAM);
    const played = matchUps().filter((match) => match.stage === MAIN && match.matchUpStatus === COMPLETED);
    expect(played).toHaveLength(1);
    expect(refused.result.context).toStrictEqual({ blockingMatchUpId: played[0].matchUpId });
    expect(refused.record).toEqual(canonicalJson(call.prepared));
    expect(refused.notices).toEqual([]);
    expect(issues()).toEqual([]);
  });

  // Class 4: a dual decided by its own exit keeps its winner while its lines project none. The line no longer
  // un-decides the WALKOVER dual, so nothing is taken back from the consolation
  it('a line scored in a dual won by WALKOVER, its winner already fed on, keeps the dual (team)', () => {
    const call = prepareCall(walkoverDualLine);
    const { expected, draw, dual, line, result } = expectedWalkoverLine(call);
    const source = matchUps().find((m) => m.matchUpId === dual.matchUpId);
    const winner = source.sides.find((side: any) => side.sideNumber === 1).participantId;
    expect(winner).toBeDefined();
    const consolation = (record: Tournament) =>
      record.events![0].drawDefinitions![0].structures!.find((s) => s.stage === CONSOLATION)!;
    const before = consolation(call.prepared);
    const seat = positionAssignmentsOf(before)!.find((a) => a.participantId === winner)!;
    expect(seat).toBeDefined();

    recorder.asked = 0;
    settle.onCopy = 0;
    const played = playWithNoticeKeys(call);
    expect([recorder.asked, played.v1Writes, settle.onCopy]).toEqual([0, 0, 0]);
    expect(played.arrayStack).toBe(true);
    expect(played.result).toStrictEqual(result);
    expect(played.record).toBe(canonicalJson(expected));
    expect(played.graph).toStrictEqual(objectGraph([toBePlayed.score, expected, result]));

    const stored = storedRecord();
    const main = stored.events![0].drawDefinitions![0].structures!.find((s) => s.stage === MAIN)!;
    const held = matchUpsOf(main)!.find((m) => m.matchUpId === dual.matchUpId)!;
    expect([held.matchUpStatus, held.winningSide]).toEqual([WALKOVER, 1]);
    expect(held.tieMatchUps!.find((m) => m.matchUpId === line.matchUpId)).toStrictEqual(line);
    // Keep the team in the same seat, including its line-up and every exit receipt.
    const after = consolation(stored);
    expect(positionAssignmentsOf(after)!.find((a) => a.drawPosition === seat.drawPosition)).toStrictEqual(seat);
    expect(after).toStrictEqual(before);

    const key = (id: string) => `${expected.tournamentId}|${id}`;
    expect(played.keys).toStrictEqual([
      [UPDATE_INCONTEXT_MATCHUP, key(line.matchUpId)],
      [MODIFY_MATCHUP, key(line.matchUpId)],
      [MODIFY_DRAW_DEFINITION, key(draw.drawId)],
      [MODIFY_MATCHUP, key(dual.matchUpId)],
    ]);
    expect(played.notices.map((notice) => notice.split(' ')[0])).toEqual([
      MODIFY_DRAW_DEFINITION,
      MODIFY_MATCHUP,
      MODIFY_MATCHUP,
      UPDATE_INCONTEXT_MATCHUP,
    ]);
  });

  // The recorded call settles once on the copy, then delivers the result changes.
  it('removing a qualifier keeps the other qualifier left in MAIN by an edited record', () => {
    const call = prepareCall(plantedHeldBack);
    recorder.asked = 0;
    settle.onCopy = 0;
    const played = playCall(call);
    expect(played.result.success, JSON.stringify(played.result)).toEqual(true);
    expect(played.v1Writes).toEqual(0);
    expect(recorder.asked).toBe(1);
    expectStoredResult(played.record, String(call.params.matchUpId), call.params.outcome as Record<string, unknown>);
    assertResultNotices({ ...played, recordBefore: canonicalJson(call.prepared) });
    const winner = matchUps().find((match) => match.stage === MAIN && match.matchUpStatus === COMPLETED);
    expect(winner?.winningSide).toBe(1);
    expect(settle.onCopy).toEqual(1);
    expect(issues()).toEqual(PLANTED_ISSUES);
  });
});

describe('a call with no captured instant: the recording holds the instants v1 read on the copy', () => {
  const EPOCH = Date.parse('2026-11-18T00:00:00.000Z');

  /** the call made directly, outside every engine, the source advancing 100 ms at each read */
  function direct({ prepared, params }: RecordedCall) {
    const roots: Tournament = structuredClone(prepared);
    const event = roots.events?.[0] as NonNullable<Tournament['events']>[number];
    const drawDefinition = event.drawDefinitions?.[0] as any;
    setSubscriptions({ subscriptions: {} });
    deleteNotices();
    let reads = 0;
    setClock(() => EPOCH + ++reads * 100);

    v1Writes.count = 0;
    let returned: any;
    let thrown: string | undefined;
    try {
      returned = setMatchUpStatus({
        ...structuredClone(params),
        tournamentRecord: roots,
        drawDefinition,
        event,
      } as any);
    } catch (error) {
      thrown = String(error);
    }

    setClock('2026-10-25T00:02:00.000Z');
    const { stack: _stack, ...result } = returned ?? {};
    return {
      record: canonicalJson(roots),
      v1Writes: v1Writes.count,
      thrown,
      result,
      reads,
    };
  }

  it('uses the instants of the single settle pass to clear a qualifying result', () => {
    const call = prepareCall(plantedHeldBack);
    settle.onCopy = 0;
    const played = direct(call);
    expect(played.thrown).toBeUndefined();
    expect(played.result.success).toBe(true);
    expect(played.result.qualifierRemoved).toBe(true);
    expect(played.reads).toBe(8);
    expect(settle.onCopy).toEqual(1);
    expect(played.v1Writes).toEqual(0);
    const cleared = expectStoredResult(played.record, String(call.params.matchUpId), { matchUpStatus: TO_BE_PLAYED });
    expect(cleared.updatedAt).toBe(new Date(EPOCH + 300).toISOString());
  });
});
