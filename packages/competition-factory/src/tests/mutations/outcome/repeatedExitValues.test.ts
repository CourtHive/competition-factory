import { playCall, prepareCall, type RecordedCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { findTarget, SWAP_CARRIED } from '@Tests/testHarness/outcome/directionFixtures';
import { storedReceiptKey } from '@Tests/testHarness/outcome/storedReceiptKey';
import { replay } from '@Tests/testHarness/exitPropagation/sweep';
import { setSubscriptions } from '@Global/state/globalState';
import { readFileSync } from 'node:fs';

import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { expectReturnParity } from '@Tests/testHarness/outcome/returnParity';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import * as direction from '@Mutate/matchUps/outcome/direction';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { afterEach, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import { setClock } from '@Tools/clock';
import { stored } from './clearRecord';

// constants and types
import {
  BYE,
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  RETIRED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import type { HydratedMatchUp } from '@Types/hydrated';

afterEach(() => {
  vi.restoreAllMocks();

  setSubscriptions({ subscriptions: {} });
  setClock();
});

function repeat(status: typeof WALKOVER | typeof DEFAULTED | typeof RETIRED) {
  return prepareCall(() => {
    const drawId = 'd';
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType: DOUBLE_ELIMINATION, drawSize: 8, drawId }],
      setState: true,
      nonRandom: 1,
    });
    const matches = (): HydratedMatchUp[] => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
    const first = matches().filter((m) => m.structureName === 'Main' && m.roundNumber === 1);
    const source = first.find((m) => m.roundPosition === 1)!;
    const paired = first.find((m) => m.matchUpId !== source.matchUpId && m.winnerMatchUpId === source.winnerMatchUpId)!;
    const retired = status === RETIRED;
    const score = { scoreStringSide1: '6-3', scoreStringSide2: '3-6', sets: [{ side1Score: 6, side2Score: 3 }] };
    const params = {
      drawId,
      matchUpId: source.matchUpId,
      propagateExitStatus: true,
      outcome: { matchUpStatus: status, winningSide: 1, ...(retired ? { score } : {}) },
    };
    expect(tournamentEngine.setMatchUpStatus(params).success).toBe(true);
    const play = (matchUpId: string, outcome = { winningSide: 1 }) =>
      expect(tournamentEngine.setMatchUpStatus({ ...params, matchUpId, outcome }).success).toBe(true);
    if (retired) play(paired.matchUpId);
    else expect(tournamentEngine.setMatchUpStatus({ ...params, matchUpId: paired.matchUpId }).success).toBe(true);
    play(source.winnerMatchUpId!);
    if (retired) play(source.loserMatchUpId!);
    return params;
  });
}

function compare(call: RecordedCall) {
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  recorder.mockReturnValue(undefined);
  const writer = vi.spyOn(stateWriter, 'setMatchUpState');
  const route = vi.spyOn(direction, 'planDirection');
  const reference = playCall(call);
  expect(reference.result.success).toBe(true);
  {
    writer.mockClear();
    const actual = playCall(call);
    expect(writer).not.toHaveBeenCalled();
    expectReturnParity(actual, reference);
    expect(actual.arrayStack).toBe(reference.arrayStack);
    expect(actual.record).toBe(reference.record);
    expect(actual.graph).toStrictEqual(reference.graph);
    expect(actual.notices).toStrictEqual(reference.notices);
  }
  expect(
    route.mock.calls.some(
      ([request, , name]) => name === 'apply-values' && request.matchUpId === call.params.matchUpId,
    ),
  ).toBe(true);
  expect(recorder).not.toHaveBeenCalled();
  return reference;
}

it.each([WALKOVER, DEFAULTED, RETIRED] as const)('repeats %s under a played-on winner', (status) => {
  compare(repeat(status));
});

it('refreshes only the repeated loser’s receipt when two walkovers meet', () => {
  const call = repeat(WALKOVER);
  const matches = call.prepared.events![0].drawDefinitions![0].structures!.flatMap((s) => matchUpsOf(s) ?? []);
  const carry = matches
    .flatMap((m) => Object.values(m.sideExitProvenance ?? {}))
    .find((e) => e.sourceMatchUpId === call.params.matchUpId && e.matchUpStatus === WALKOVER);
  expect(carry).toBeDefined();
  const landing = matches.find((m) => Object.values(m.sideExitProvenance ?? {}).includes(carry!))!;
  expect(landing.matchUpStatus).toBe(DOUBLE_WALKOVER);
  const receipts = structuredClone(landing.sideExitProvenance);
  expect(Object.keys(receipts!)).toHaveLength(2);
  carry!.matchUpStatus = DEFAULTED;
  compare(call);
  const after = stored(landing.matchUpId);
  expect(after.sideExitProvenance).toStrictEqual(receipts);
  expect(after.matchUpStatus).toBe(DOUBLE_WALKOVER);
  expect(after.drawPositions).toStrictEqual(landing.drawPositions);
});

it('rescores the retirement beneath the played-on winner', () => {
  const call = repeat(RETIRED);
  call.params.outcome = {
    winningSide: 1,
    matchUpStatus: RETIRED,
    score: {
      scoreStringSide1: '6-2',
      scoreStringSide2: '2-6',
      sets: [{ side1Score: 6, side2Score: 2 }],
    },
  };
  compare(call);
});

/**
 * Rebuild the public pre-step record using the same seed, policy and schedule as the census. `notScoreable` names the
 * steps the replay now skips: a matchUp that holds one participant when the census schedule reaches it.
 */
function repeatFromSchedule(file: string, seed: number, index: number, notScoreable: number[] = []) {
  return prepareCall(() => {
    const fixture = new URL(`../../fixtures/exitPropagation/${file}`, import.meta.url);
    const scenario = readFileSync(fixture, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
      .find((s) => s.seed === seed);
    const drawId = 'd';
    const skipped: [number, string][] = [];
    setSubscriptions({});
    const { counts } = replay(
      scenario.config,
      scenario.steps.slice(0, index),
      drawId,
      scenario.policyDefinitions,
      undefined,
      {
        relational: false,
        stopOnFailure: true,
        onStep: ({ index: at, skipped: reason }) => void (reason && skipped.push([at, reason])),
      },
    );
    expect(skipped).toEqual(notScoreable.map((at) => [at, 'not-scoreable']));
    expect(counts.scheduleAttempted).toBe(index - notScoreable.length);
    const next = scenario.steps[index];
    const matches: HydratedMatchUp[] = tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
    const source = matches.find(
      (m) =>
        m.structureName === next.structureName &&
        m.roundNumber === next.roundNumber &&
        m.roundPosition === next.roundPosition,
    )!;
    return {
      drawId,
      matchUpId: source.matchUpId,
      outcome: next.outcome,
      propagateExitStatus: true,
      allowChangePropagation: false,
    };
  });
}

// Main 1|5's walkover passes a BYE and stands in a later convergence.
function byeHeldRepeat() {
  const call = repeatFromSchedule('stallScaleSchedules20261009cd.jsonl', 20117658, 8);
  const origins = call.prepared
    .events![0].drawDefinitions![0].structures!.flatMap((s) => matchUpsOf(s) ?? [])
    .filter((m) => Object.values(m.sideExitProvenance ?? {}).some((e) => e?.sourceMatchUpId === call.params.matchUpId));
  expect(origins.map((m) => m.matchUpStatus).sort()).toEqual([BYE, DOUBLE_WALKOVER]);
  return call;
}

it('repeats the carry through a BYE into the later convergence', () => {
  compare(byeHeldRepeat());
});

it('repairs only the stale carry on the intervening BYE when the standing label matches', () => {
  const call = byeHeldRepeat();
  const matches = call.prepared.events![0].drawDefinitions![0].structures!.flatMap((s) => matchUpsOf(s) ?? []);
  const held = matches
    .filter((m) => m.matchUpStatus === BYE)
    .flatMap((m) => Object.values(m.sideExitProvenance ?? {}))
    .find((e) => e.sourceMatchUpId === call.params.matchUpId)!;
  expect(held.matchUpStatus).toBe(WALKOVER);
  held.matchUpStatus = DEFAULTED;
  held.previousMatchUpStatus = DEFAULTED;
  const reference = compare(call);
  const after = JSON.parse(reference.record) as typeof call.prepared;
  const repaired = after
    .events![0].drawDefinitions![0].structures!.flatMap((s) => matchUpsOf(s) ?? [])
    .filter((m) => m.matchUpStatus === BYE)
    .flatMap((m) => Object.values(m.sideExitProvenance ?? {}))
    .find((e) => e.sourceMatchUpId === call.params.matchUpId);
  expect(repaired).toMatchObject({ matchUpStatus: WALKOVER, previousMatchUpStatus: WALKOVER });
});

it('repeating the unscored East walkover leaves the score absent', () => {
  const call = repeatFromSchedule('stallScaleSchedules20261011h.jsonl', 20318646, 28, [16, 18, 20]);
  const source = (record: typeof call.prepared) =>
    record
      .events![0].drawDefinitions![0].structures!.flatMap((s) => matchUpsOf(s) ?? [])
      .find((m) => m.matchUpId === call.params.matchUpId)!;
  expect(source(call.prepared).matchUpStatus).toBe(WALKOVER);
  expect(Object.hasOwn(source(call.prepared), 'score')).toBe(false);
  const reference = compare(call);
  expect(Object.hasOwn(source(JSON.parse(reference.record)), 'score')).toBe(false);
  assertResultNotices({ ...reference, recordBefore: JSON.stringify(call.prepared) });
});

it.each(['JSON null', 'own undefined', 'absent'] as const)(
  'preserves side 2 and the public call when side 1 of a further COMPASS origin is %s',
  (slot) => {
    // `West|1|2` holds a DEFAULTED carried from `East|1|3` with nobody opposite until `East|1|4` is played: it waits,
    // pending, and sends its carrier on to `South|1|1` only once decided, so the census's three calls there (steps 16,
    // 18 and 20) find one participant and are not made. The origin's provenance is reached all the same.
    const call = repeatFromSchedule('stallScaleSchedules20261011h.jsonl', 20318646, 28, [16, 18, 20]);
    const west = call.prepared.events![0].drawDefinitions![0].structures!.find((s) => s.structureName === 'West');
    const farther = (matchUpsOf(west) ?? []).find((m) => m.roundNumber === 2 && m.roundPosition === 1)!;
    const provenance = farther.sideExitProvenance!;
    const first = storedReceiptKey(call.prepared, farther, 1);
    const second = storedReceiptKey(call.prepared, farther, 2);
    expect(provenance[first]?.matchUpStatus).toBe(DEFAULTED);
    expect(provenance[second]?.previousMatchUpStatus).toBe(WALKOVER);
    const kept = structuredClone(provenance[second]);
    if (slot === 'absent') delete provenance[first];
    else Object.assign(provenance, { [first]: slot === 'JSON null' ? null : undefined });
    const reference = compare(call);
    assertResultNotices({ ...reference, recordBefore: JSON.stringify(call.prepared) });
    expect(reference.notices).toHaveLength(2);
    const after = JSON.parse(reference.record) as typeof call.prepared;
    const stored = after
      .events![0].drawDefinitions![0].structures!.flatMap((s) => matchUpsOf(s) ?? [])
      .find((m) => m.matchUpId === farther.matchUpId);
    expect(stored?.sideExitProvenance?.[second]).toEqual(kept);
  },
);

it('replaces a retirement with the same winner after both players have played on', () => {
  const call = repeat(RETIRED);
  const matches = call.prepared.events![0].drawDefinitions![0].structures!.flatMap((s) => matchUpsOf(s) ?? []);
  const source = defined(matches.find((m) => m.matchUpId === call.params.matchUpId));
  const onward = defined(matches.find((m) => m.matchUpId === source.winnerMatchUpId));
  const linked = defined(matches.find((m) => m.matchUpId === source.loserMatchUpId));
  expect(source.matchUpStatus).toBe(RETIRED);
  expect(source.score?.scoreStringSide1).toBe('6-3');
  expect(onward.matchUpStatus).toBe(COMPLETED);
  expect(linked.matchUpStatus).toBe(COMPLETED);

  call.params.outcome = { winningSide: 1 };
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  expect(playCall(call).result.success).toBe(true);
  expect(recorder).not.toHaveBeenCalled();
  expect(stored(source.matchUpId)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
  expect(stored(source.matchUpId).score).toStrictEqual(source.score);
  expect(stored(onward.matchUpId)).toStrictEqual(onward);
  expect(stored(linked.matchUpId)).toStrictEqual(linked);
});

it('changes the returning finalist while keeping the result entered after the walkover', () => {
  const at = (structureName: string, roundNumber: number, roundPosition = 1) =>
    findTarget({ structureName, roundNumber, roundPosition });
  const call = prepareCall(() => {
    const drawId = 'd';
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 6, drawId }],
      setState: true,
      nonRandom: 9100555,
    });
    const params = { drawId, ...SWAP_CARRIED };
    const enter = (matchUpId: string, outcome: { winningSide?: number; matchUpStatus?: string }) =>
      expect(tournamentEngine.setMatchUpStatus({ ...params, matchUpId, outcome }).success).toBe(true);
    enter(at('Main', 1, 2), { winningSide: 1 });
    const matchUpId = at('Main', 1, 3);
    enter(matchUpId, { winningSide: 1 });
    enter(at('Main', 2, 2), { matchUpStatus: DOUBLE_DEFAULT });
    enter(at('Main', 2), { matchUpStatus: WALKOVER, winningSide: 2 });
    enter(at('Backdraw', 3), { matchUpStatus: DEFAULTED, winningSide: 1 });
    return { ...params, matchUpId, outcome: { matchUpStatus: WALKOVER, winningSide: 2 } };
  });
  const final = at('Main', 4);
  const award = at('Backdraw', 2);
  const played = at('Backdraw', 3);
  const held = structuredClone([stored(award), stored(played)]);
  expect(held[0]).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
  expect(held[1]).toMatchObject({ matchUpStatus: DEFAULTED, winningSide: 1 });
  expect(stored(final).drawPositions).toEqual([3, 6]);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  expect(playCall(call).result.success).toBe(true);
  expect(recorder).not.toHaveBeenCalled();
  expect(stored(final).drawPositions).toEqual([3, 5]);
  expect([stored(award), stored(played)]).toStrictEqual(held);
});
