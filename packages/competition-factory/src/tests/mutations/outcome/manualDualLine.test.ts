import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { won } from '@Tests/testHarness/outcome/directionFixtures';
import { afterEach, expect, it, vi } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { COMPLETED, DOUBLE_DEFAULT, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'manual';

afterEach(() => {
  vi.restoreAllMocks();
  engine.reset();
  setClock();
});

function round(roundNumber: number) {
  const structure = storedRecord().events![0].drawDefinitions![0].structures![0];
  return matchUpsOf(structure)!.find((m) => m.roundNumber === roundNumber && m.roundPosition === 1)!;
}

function manualResult() {
  const { tieMatchUps, ...result } = round(1);
  return structuredClone({ result, final: round(2), otherLines: tieMatchUps!.slice(1) });
}

it('scores and clears a line without taking a manual winner out of the final', () => {
  setClock('2026-10-25T00:00:00.000Z');
  const tieFormat = resolveTieFormat(tieFormatConstants.DOMINANT_DUO);
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, drawSize: 4, eventType: TEAM, tieFormat }],
    nonRandom: 1,
    setState: true,
  });
  expect(generateAndAttachLineUps(engine, { useDefaultEventRanking: true, drawId }).success).toBe(true);
  const award = engine.setMatchUpStatus({
    matchUpId: round(1).matchUpId,
    outcome: won(2),
    disableAutoCalc: true,
    drawId,
  });
  expect(award.success).toBe(true);
  expect(round(1)).toMatchObject({ winningSide: 2, disableAutoCalc: true });
  expect(round(2).drawPositions).toContain(round(1).drawPositions![1]);
  const before = manualResult();
  expect(before.result.score).toBeDefined();
  const next = '2026-10-25T00:01:00.000Z';
  expect(before.result.updatedAt).toBeDefined();
  expect(before.result.updatedAt).not.toBe(next);
  setClock(next);
  const updated = { ...before, result: { ...before.result, updatedAt: next } };
  const line = () => round(1).tieMatchUps![0];
  const target = { matchUpId: line().matchUpId, drawId };
  const whole = vi.spyOn(recording, 'recordWholeCall');
  const writer = vi.spyOn(stateWriter, 'setMatchUpState');

  expect(engine.setMatchUpStatus({ ...target, outcome: { winningSide: 1 } }).success).toBe(true);
  expect(line()).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
  expect(manualResult()).toStrictEqual(updated);

  // A clear has no line-up refresh to stamp.
  setClock('2026-10-25T00:02:00.000Z');
  expect(engine.setMatchUpStatus({ ...target, outcome: { matchUpStatus: TO_BE_PLAYED } }).success).toBe(true);
  expect(line().matchUpStatus).toBe(TO_BE_PLAYED);
  expect(Object.hasOwn(line(), 'winningSide')).toBe(false);
  expect(manualResult()).toStrictEqual(updated);

  const closed = '2026-10-25T00:03:00.000Z';
  setClock(closed);
  const exit = engine.setMatchUpStatus({ ...target, outcome: { matchUpStatus: DOUBLE_DEFAULT } });
  expect(exit.success).toBe(true);
  expect(line().matchUpStatus).toBe(DOUBLE_DEFAULT);
  expect(exit).toMatchObject({ tieMatchUpResult: { success: true, score: before.result.score } });
  expect(manualResult()).toStrictEqual({ ...before, result: { ...before.result, updatedAt: closed } });
  expect(whole).not.toHaveBeenCalled();
  expect(writer).not.toHaveBeenCalled();
});
