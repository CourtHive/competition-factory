import { changedProvenanceRefusal, plannedProvenanceRefusal } from '@Mutate/matchUps/outcome/provenanceWrite';
import { applyOwnedPlan } from '@Mutate/matchUps/outcome/apply';
import { captureNotices } from '../notifications/noticeConformance/harness';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { DOUBLE_WALKOVER } from '@Constants/matchUpStatusConstants';
import mocksEngine from '@Assemblies/engines/mock';
import { defined } from '@Tests/helpers/defined';
import type { MatchUp } from '@Types/tournamentTypes';
import engine from '@Engines/syncEngine';
import { afterEach, expect, it } from 'vitest';

afterEach(() => {
  engine.reset();
});

function bracket(competing: boolean, legacySource = false) {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    nonRandom: 7129,
    drawProfiles: [{ drawSize: 8, participantsCount: 8 }],
  });
  const event = defined(tournamentRecord.events, 'events')[0];
  const draw = defined(event.drawDefinitions, 'draws')[0];
  const structure = defined(draw.structures, 'structures')[0];
  const matches = defined(matchUpsOf(structure), 'matches');
  const at = (round: number, position: number) =>
    defined(
      matches.find((m) => m.roundNumber === round && m.roundPosition === position),
      'match',
    );
  const source = at(1, 1);
  const receiver = at(2, 1);
  if (competing) {
    at(1, 3).winnerMatchUpId = receiver.matchUpId;
    if (legacySource) {
      const other = at(1, 4);
      const previous = { 2: { sourceMatchUpId: other.matchUpId, previousMatchUpStatus: DOUBLE_WALKOVER } } as const;
      other.sideExitProvenance = previous;
      source.sideExitProvenance = structuredClone(previous);
    }
  }
  engine.setState(tournamentRecord);
  const { matchUps } = engine.allDrawMatchUps({ drawId: draw.drawId, inContext: true });
  const donors = matchUps?.filter((m) => m.winnerMatchUpId === receiver.matchUpId).map((m) => m.roundPosition);
  expect(donors).toEqual(competing ? [1, 2, 3] : [1, 2]);
  const params = {
    drawId: draw.drawId,
    matchUpId: source.matchUpId,
    propagateExitStatus: true,
    outcome: { matchUpStatus: DOUBLE_WALKOVER },
  };
  return {
    params,
    receiver,
    structureId: structure.structureId,
    feederIds: [at(1, 1), at(1, 2), at(1, 3)].map((m) => m.matchUpId),
  };
}

it('saves the delivering feeder when two winners are paired', () => {
  const { params, receiver, structureId } = bracket(false);
  expect(engine.setMatchUpStatus(params).success).toBe(true);
  const record = engine.getTournament().tournamentRecord;
  const draw = defined(defined(record.events, 'events')[0].drawDefinitions, 'draws')[0];
  const stored = matchUpsOf(defined(draw.structures, 'structures')[0])?.find((m) => m.matchUpId === receiver.matchUpId);
  expect(Object.keys(stored?.sideExitProvenance ?? {})).toEqual([
    JSON.stringify(['winner', structureId, params.matchUpId]),
  ]);
});

it.each([false, true])('refuses three competing winner feeders atomically (force %s)', (force) => {
  const { params, receiver, feederIds } = bracket(true, force);
  const before = structuredClone(engine.getTournament().tournamentRecord);
  for (const queued of [false, true]) {
    const notices = captureNotices(() => {
      const result = queued
        ? engine.executionQueue([{ method: 'setMatchUpStatus', params: { ...params, force } }], true)
        : engine.setMatchUpStatus({ ...params, force });
      expect(result.error).toEqual(INVALID_VALUES);
      expect(result.info).toContain(receiver.matchUpId);
      for (const feederId of feederIds) expect(result.info).toContain(feederId);
    });
    expect(notices).toEqual([]);
    expect(engine.getTournament().tournamentRecord).toEqual(before);
  }
});

it('refuses an unmigrated source before evaluating its competing winner feeders', () => {
  const { params } = bracket(true, true);
  const before = structuredClone(engine.getTournament().tournamentRecord);
  const notices = captureNotices(() => {
    const result = engine.setMatchUpStatus(params);
    expect(result.error).toEqual(INVALID_VALUES);
    expect(result.info).toContain('unmigrated sideExitProvenance');
  });
  expect(notices).toEqual([]);
  expect(engine.getTournament().tournamentRecord).toEqual(before);
});

it('checks every written original before an earlier receiver with competing feeders', () => {
  const { params, receiver } = bracket(true, true);
  const stored = engine.getTournament().tournamentRecord;
  const draw = defined(defined(stored.events, 'events')[0].drawDefinitions, 'draws')[0];
  const matches = defined(matchUpsOf(defined(draw.structures, 'structures')[0]), 'matches');
  const originals = new Map(matches.map((m) => [m.matchUpId, m]));
  const source = defined(originals.get(params.matchUpId), 'source');
  const pending = { ...receiver, sideExitProvenance: { 1: { sourceMatchUpId: source.matchUpId } } };
  const before = structuredClone(stored);
  const notices = captureNotices(() => {
    const result = applyOwnedPlan({
      shape: 'direction',
      args: { drawDefinition: draw, request: { flags: { propagateRetirementAsExit: false } } },
      ops: [
        { op: 'setSideExitProvenance', matchUpId: receiver.matchUpId, provenance: pending.sideExitProvenance },
        { op: 'setMatchUpDrawPositions', matchUpId: source.matchUpId, drawPositions: [] },
      ],
    });
    expect(result.error).toEqual(INVALID_VALUES);
    expect(result.info).toContain('unmigrated sideExitProvenance');
    const rehearsal = changedProvenanceRefusal([pending, source], originals, () => originals.values());
    expect(rehearsal?.info).toContain('unmigrated sideExitProvenance');
  });
  expect(notices).toEqual([]);
  expect(stored).toEqual(before);
});

it('withdrawing a BYE checks only the winners whose positions it clears', () => {
  const legacy: MatchUp = {
    matchUpId: 'winner',
    sideExitProvenance: { 1: { sourceMatchUpId: 'origin', previousMatchUpStatus: DOUBLE_WALKOVER } },
  };
  const stored = new Map([[legacy.matchUpId, legacy]]);
  const withdrawal = { op: 'withdrawBye', structureId: 'structure', drawPosition: 1 } as const;
  expect(plannedProvenanceRefusal([withdrawal], stored, true)).toBeUndefined();
  const targeted = { ...withdrawal, clearedWinnerIds: [legacy.matchUpId] };
  expect(plannedProvenanceRefusal([targeted], stored, true)?.error).toEqual(INVALID_VALUES);
  expect(plannedProvenanceRefusal([targeted], stored, false)).toBeUndefined();
});

it('publishes no assignment notice for an absent structure in a notice-only plan', () => {
  const { params } = bracket(false);
  const draw = defined(engine.getEvent({ drawId: params.drawId }).drawDefinition, 'draw');
  const before = structuredClone(draw);
  const notices = captureNotices(() => {
    const result = applyOwnedPlan({
      shape: 'direction',
      args: { drawDefinition: draw, request: { flags: { propagateRetirementAsExit: false } } },
      ops: [{ op: 'announcePositionAssignments', structureId: 'absent-structure' }],
    });
    expect(result.success, JSON.stringify(result)).toBe(true);
  });
  expect(notices).toEqual([]);
  expect(draw).toEqual(before);
});
