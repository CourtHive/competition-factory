import { getDrawMatchUps } from '@Tests/testHarness/exitPropagation/transitions';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import { POLICY_OFF } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import { DOUBLE_ELIMINATION, PLAYOFF } from '@Constants/drawDefinitionConstants';
import type { MatchUpStatusUnion } from '@Types/tournamentTypes';

afterEach(() => {
  vi.restoreAllMocks();
  engine.reset();
});

const drawId = 'completed-award';

function match(name: string, round: number, position: number) {
  return getDrawMatchUps(drawId).find(
    (m) => m.structureName === name && m.roundNumber === round && m.roundPosition === position,
  )!;
}

function play(
  name: string,
  round: number,
  position: number,
  outcome: { winningSide?: number; matchUpStatus?: MatchUpStatusUnion },
) {
  const matchUpId = match(name, round, position).matchUpId;
  expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus: true }).success).toBe(true);
  expect(drawInvariants(storedRecord())).toEqual([]);
}

it('places both finalists when a Main winner and a Backdraw return reach the same empty final', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: DOUBLE_ELIMINATION, drawSize: 4 }],
    nonRandom: 371,
    setState: true,
  });
  play('Main', 1, 1, { matchUpStatus: DOUBLE_DEFAULT });
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  play('Main', 1, 2, { winningSide: 2 });
  expect(recorded).not.toHaveBeenCalled();
  expect(match('Main', 2, 1).winningSide).toBe(2);
  expect(match('Main', 3, 1).drawPositions).toEqual([3, 4]);
});

it('distinguishes a Backdraw BYE on 1 from a Main finalist on 1', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 6 }],
    policyDefinitions: POLICY_OFF,
    nonRandom: 20590443,
    setState: true,
  });
  play('Main', 1, 2, { matchUpStatus: DEFAULTED, winningSide: 1 });
  play('Main', 2, 1, { matchUpStatus: DOUBLE_WALKOVER });
  play('Main', 1, 3, { matchUpStatus: DOUBLE_WALKOVER });
  play('Main', 1, 3, { winningSide: 2 });
  play('Main', 2, 1, { winningSide: 1 });
  play('Main', 2, 2, { matchUpStatus: DOUBLE_WALKOVER });
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  play('Backdraw', 2, 1, { winningSide: 2 });
  expect(recorded).not.toHaveBeenCalled();
  expect(match('Backdraw', 4, 1).drawPositions).toEqual([1, 4]);
  expect(match('Main', 4, 1).drawPositions).toEqual([1, 5]);
});

it('plans a PLAYOFF loser arriving opposite a carried walkover', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: PLAYOFF, drawSize: 8 }],
    nonRandom: 771,
    setState: true,
  });
  play('1-8', 1, 1, { matchUpStatus: WALKOVER, winningSide: 1 });
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  play('1-8', 1, 2, { winningSide: 1 });
  expect(recorded).not.toHaveBeenCalled();
  expect(match('5-8', 1, 1)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
  expect(match('5-8', 2, 1).drawPositions).toEqual([2]);
});
