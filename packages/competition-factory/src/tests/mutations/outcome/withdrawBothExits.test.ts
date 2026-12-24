import { draw, drawId, frozenInstant, snapshot, stored } from './clearRecord';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { DOUBLE_DEFAULT, DOUBLE_WALKOVER, BYE, WALKOVER, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { COMPASS } from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

beforeEach(() => {
  setClock(frozenInstant);
});
afterEach(() => {
  vi.restoreAllMocks();
  setClock();
});

function opening(position: number) {
  return defined(matchUpsOf(draw().structures?.[0])?.find((m) => m.roundNumber === 1 && m.roundPosition === position));
}

function write(matchUpId: string, outcome: MatchUpOutcome) {
  const result = engine.setMatchUpStatus({
    drawId,
    matchUpId,
    outcome: structuredClone(outcome),
    propagateExitStatus: true,
  });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
}

function prepare() {
  const generated = mocks.generateTournamentRecord({
    policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: true } },
    drawProfiles: [{ drawType: COMPASS, drawSize: 8, drawId }],
    nonRandom: 400102,
    setState: true,
  });
  expect(generated.success).toBe(true);
  const [source, other] = [opening(1), opening(2)];
  const winner = defined(source.winnerMatchUpId);
  const loser = defined(source.loserMatchUpId);
  expect(other.winnerMatchUpId).toBe(winner);
  expect(other.loserMatchUpId).toBe(loser);
  return { source: source.matchUpId, other: other.matchUpId, winner, loser };
}

it.each([DOUBLE_WALKOVER, DOUBLE_DEFAULT] as const)(
  'clearing %s releases its award and its loser BYE',
  (matchUpStatus) => {
    const { source, other, winner, loser } = prepare();
    write(other, { matchUpStatus: WALKOVER, winningSide: 1 });
    const before = snapshot();
    write(source, { matchUpStatus });
    expect(stored(winner).winningSide).toBeDefined();
    expect(stored(loser).matchUpStatus).toBe(BYE);
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    write(source, { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true });
    expect(recorder).not.toHaveBeenCalled();
    expect(stored(source).matchUpStatus).toBe(TO_BE_PLAYED);
    expect(stored(winner).winningSide).toBeUndefined();
    expect(stored(loser).matchUpStatus).toBe(WALKOVER);
    expect(Object.values(stored(loser).sideExitProvenance ?? {})).toEqual([
      expect.objectContaining({ sourceMatchUpId: other, matchUpStatus: WALKOVER }),
    ]);
    expect(snapshot().record).toStrictEqual(before.record);
  },
);

it('replacing a double exit by a played win releases the BYE and keeps the other feeder', () => {
  const { source, other } = prepare();
  const played = { winningSide: 2 };
  write(other, { matchUpStatus: DOUBLE_WALKOVER });
  const before = structuredClone(storedRecord());
  write(source, played);
  const forward = snapshot();
  expect(engine.setState(before, false).success).toBe(true);
  write(source, { matchUpStatus: DOUBLE_WALKOVER });
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  write(source, played);
  expect(recorder).not.toHaveBeenCalled();
  expect(snapshot().record).toStrictEqual(forward.record);
});

it.each(['clear', 'win'])('keeps the BYE owed by two other exits after a %s', (correction) => {
  const generated = mocks.generateTournamentRecord({
    policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: true } },
    drawProfiles: [{ drawType: COMPASS, drawSize: 16, drawId }],
    nonRandom: 7,
    setState: true,
  });
  expect(generated.success).toBe(true);
  const walkover = { matchUpStatus: WALKOVER, winningSide: 1 } as const;
  write(opening(1).matchUpId, walkover);
  write(opening(2).matchUpId, walkover);
  const west = stored(defined(opening(1).loserMatchUpId));
  expect(west.matchUpStatus).toBe(DOUBLE_WALKOVER);
  const pending = defined(west.winnerMatchUpId);
  const southwest = defined(stored(pending).loserMatchUpId);
  const source = opening(4).matchUpId;
  const played = defined(mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 2 }).outcome);
  const before = structuredClone(storedRecord());
  if (correction === 'win') write(source, played);
  const fresh = snapshot();
  expect(stored(southwest).matchUpStatus).toBe(BYE);

  expect(engine.setState(before, false).success).toBe(true);
  write(source, { matchUpStatus: DOUBLE_WALKOVER });
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  const clear: MatchUpOutcome = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true };
  write(source, correction === 'win' ? played : clear);
  expect(recorder).not.toHaveBeenCalled();
  expect(stored(pending).matchUpStatus).toBe(WALKOVER);
  expect(stored(pending).winningSide).toBeUndefined();
  expect(stored(southwest).matchUpStatus).toBe(BYE);
  const bracket = defined(draw().structures?.find((s) => s.structureName === 'Southwest'));
  expect(positionAssignmentsOf(bracket)?.find((a) => a.drawPosition === 1)?.bye).toBe(true);
  expect(snapshot().record).toStrictEqual(fresh.record);
});
