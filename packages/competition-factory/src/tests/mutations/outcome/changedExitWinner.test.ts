import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { draw, drawId, frozenInstant, stored } from './clearRecord';
import { afterEach, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { FIRST_ROUND_LOSER_CONSOLATION, FEED_IN_CHAMPIONSHIP } from '@Constants/drawDefinitionConstants';
import { DEFAULTED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

afterEach(() => {
  vi.restoreAllMocks();
  setClock();
});

function prepare(drawType: typeof FIRST_ROUND_LOSER_CONSOLATION | typeof FEED_IN_CHAMPIONSHIP, drawSize: number) {
  setClock(frozenInstant);
  const result = mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType, drawSize }],
    nonRandom: 411782,
    setState: true,
  });
  expect(result.success).toBe(true);
}

function opening(position: number) {
  return defined(matchUpsOf(draw().structures?.[0])?.find((m) => m.roundNumber === 1 && m.roundPosition === position));
}

function enter(matchUpId: string, outcome: MatchUpOutcome) {
  const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus: true });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
}

function playerAt(position: number, index: number) {
  const seat = positionAssignmentsOf(draw().structures?.[index])?.find((a) => a.drawPosition === position);
  return defined(seat?.participantId);
}

it('the new winner advances and the old winner carries the walkover without a blank score', () => {
  prepare(FEED_IN_CHAMPIONSHIP, 16);
  const source = opening(1);
  const next = defined(source.winnerMatchUpId);
  const receiver = defined(source.loserMatchUpId);
  enter(
    source.matchUpId,
    defined(mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 }).outcome),
  );
  expect(stored(source.matchUpId).score?.sets).toHaveLength(2);
  expect(stored(next).drawPositions).toStrictEqual([1]);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  enter(source.matchUpId, { matchUpStatus: WALKOVER, winningSide: 2, score: { sets: [] } });
  expect(recorder).not.toHaveBeenCalled();
  expect(stored(source.matchUpId)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
  expect(Object.hasOwn(stored(source.matchUpId), 'score')).toBe(false);
  expect(stored(next).drawPositions).toStrictEqual([2]);
  const pending = stored(receiver);
  expect(pending.matchUpStatus).toBe(WALKOVER);
  expect(pending.winningSide).toBeUndefined();
  expect(Object.values(pending.sideExitProvenance ?? {})).toEqual([
    expect.objectContaining({ sourceMatchUpId: source.matchUpId, matchUpStatus: WALKOVER }),
  ]);
  const loser = playerAt(1, 0);
  const assigned = positionAssignmentsOf(draw().structures?.[1])?.find((a) => a.participantId === loser);
  expect(pending.drawPositions).toContain(defined(assigned?.drawPosition));
});

it('keeps a played score when the other side wins by default and no score is submitted', () => {
  prepare(FEED_IN_CHAMPIONSHIP, 16);
  const source = opening(1);
  const receiver = defined(source.loserMatchUpId);
  enter(
    source.matchUpId,
    defined(mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 }).outcome),
  );
  const score = structuredClone(defined(stored(source.matchUpId).score));
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  enter(source.matchUpId, { matchUpStatus: DEFAULTED, winningSide: 2 });
  expect(recorder).not.toHaveBeenCalled();
  expect(stored(source.matchUpId)).toMatchObject({ matchUpStatus: DEFAULTED, winningSide: 2 });
  expect(stored(source.matchUpId).score).toStrictEqual(score);
  expect(stored(defined(source.winnerMatchUpId)).drawPositions).toStrictEqual([2]);
  expect(stored(receiver).matchUpStatus).toBe(DEFAULTED);
  expect(Object.values(stored(receiver).sideExitProvenance ?? {})).toEqual([
    expect.objectContaining({ sourceMatchUpId: source.matchUpId, matchUpStatus: DEFAULTED }),
  ]);
});

it.each([false, true])('keeps the first score time when the exit changes carrier, awarded=%s', (awarded) => {
  prepare(FIRST_ROUND_LOSER_CONSOLATION, 8);
  const source = opening(3);
  const receiver = defined(source.loserMatchUpId);
  if (awarded) enter(opening(4).matchUpId, { winningSide: 2 });
  enter(source.matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1 });
  const before = stored(receiver);
  const time = defined(before.schedule?.scoredTime);
  expect(before.matchUpStatus).toBe(DEFAULTED);
  expect(before.winningSide).toBe(awarded ? 2 : undefined);
  expect(playerAt(3, 1)).toBe(playerAt(6, 0));

  setClock('2026-05-01T12:05:00.000Z');
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  enter(source.matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 });
  expect(recorder).not.toHaveBeenCalled();
  const after = stored(receiver);
  expect(after.matchUpStatus).toBe(WALKOVER);
  expect(after.winningSide).toBe(awarded ? 2 : undefined);
  expect(after.schedule?.scoredTime).toEqual(time);
  expect(playerAt(3, 1)).toBe(playerAt(5, 0));
  expect(Object.values(after.sideExitProvenance ?? {})).toEqual([
    expect.objectContaining({
      sourceMatchUpId: source.matchUpId,
      previousMatchUpStatus: WALKOVER,
      matchUpStatus: WALKOVER,
    }),
  ]);
});
