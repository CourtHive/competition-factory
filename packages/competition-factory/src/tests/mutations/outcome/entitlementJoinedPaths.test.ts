import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import { POLICY_OFF } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { BYE, DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { MatchUpStatusUnion, Score } from '@Types/tournamentTypes';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import {
  COMPASS,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';

afterEach(() => {
  vi.restoreAllMocks();
  engine.reset();
});

const drawId = 'meeting-paths';
function draw(
  drawType: string,
  drawSize: number,
  participantsCount: number,
  nonRandom: number,
  policyOff = drawType === FEED_IN_CHAMPIONSHIP,
) {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawType, drawId, drawSize, participantsCount }],
    ...(policyOff && { policyDefinitions: POLICY_OFF }),
    nonRandom,
    setState: true,
  });
}

function structure(name: string) {
  const drawDefinition = storedRecord().events![0].drawDefinitions![0];
  return drawDefinition.structures!.find((s) => s.structureName === name)!;
}

function match(name: string, round: number, position: number) {
  return matchUpsOf(structure(name))!.find((m) => m.roundNumber === round && m.roundPosition === position)!;
}

function play(
  round: number,
  position: number,
  outcome: { winningSide?: 1 | 2; matchUpStatus?: MatchUpStatusUnion; score?: Score },
  name = 'Main',
) {
  const matchUpId = match(name, round, position).matchUpId;
  expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus: true }).success).toBe(true);
  expect(drawInvariants(storedRecord())).toEqual([]);
}

it('joins the Main loser BYE and a default carried by the other consolation feeder', () => {
  draw(FIRST_MATCH_LOSER_CONSOLATION, 8, 8, 20754793);
  play(1, 3, { matchUpStatus: DEFAULTED, winningSide: 1, score: { sets: [{ side1Score: 6, side2Score: 3 }] } });
  play(1, 2, { matchUpStatus: DEFAULTED, winningSide: 1 });
  play(1, 4, { winningSide: 1 });
  play(2, 2, { matchUpStatus: DOUBLE_DEFAULT });
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  play(1, 1, { matchUpStatus: DOUBLE_DEFAULT });
  expect(recorded).not.toHaveBeenCalled();
  expect(match('Consolation', 2, 1).drawPositions).toEqual([1, 4]);
  expect(match('Consolation', 3, 1)).toMatchObject({ matchUpStatus: DEFAULTED, winningSide: 2, drawPositions: [4, 6] });
});

it('joins a player through two BYEs with a player awarded a walkover in the other half', () => {
  draw(FEED_IN_CHAMPIONSHIP, 16, 11, 20080614);
  play(1, 7, { matchUpStatus: WALKOVER, winningSide: 2 });
  play(2, 4, {
    matchUpStatus: RETIRED,
    winningSide: 1,
    score: { sets: [{ side1Score: 6, side2Score: 3 }], scoreStringSide1: '6-3', scoreStringSide2: '3-6' },
  });
  play(2, 2, { matchUpStatus: DOUBLE_DEFAULT });
  play(1, 5, { matchUpStatus: DOUBLE_WALKOVER });
  play(3, 2, { winningSide: 1 });
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  play(1, 2, { matchUpStatus: DOUBLE_DEFAULT });
  expect(recorded).not.toHaveBeenCalled();
  expect(match('Consolation', 3, 2).matchUpStatus).toBe(DOUBLE_WALKOVER);
  expect(match('Consolation', 5, 1).drawPositions).toEqual([3, 4]);
  expect(match('Consolation', 5, 1)).not.toHaveProperty('winningSide');
});

it('accepts two empty score strings without writing them on either end of the winner link', () => {
  draw(SINGLE_ELIMINATION, 16, 16, 771);
  play(1, 1, { winningSide: 1 });
  play(1, 2, { winningSide: 1 });
  play(1, 3, { matchUpStatus: DOUBLE_DEFAULT });
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  play(2, 1, { matchUpStatus: DOUBLE_DEFAULT, score: { scoreStringSide1: '', scoreStringSide2: '' } });
  expect(recorded).not.toHaveBeenCalled();
  expect(match('Main', 2, 1)).not.toHaveProperty('score');
  expect(match('Main', 3, 1)).toMatchObject({ matchUpStatus: DEFAULTED });
  expect(match('Main', 3, 1)).not.toHaveProperty('score');
});

it('advances the reserved seat of the pending default past the new North BYE', () => {
  draw(COMPASS, 32, 27, 20521366, true);
  play(1, 4, { matchUpStatus: WALKOVER, winningSide: 1 }, 'East');
  play(2, 2, { matchUpStatus: DOUBLE_DEFAULT }, 'East');
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  play(1, 2, { matchUpStatus: DOUBLE_WALKOVER }, 'East');
  expect(recorded).not.toHaveBeenCalled();
  expect(match('North', 1, 1).matchUpStatus).toBe(BYE);
  const next = match('North', 2, 1);
  expect(next.drawPositions).toContain(2);
  expect(next.matchUpStatus).toBe(DEFAULTED);
  expect(next.winningSide).toBeUndefined();
});

it('takes back an empty reservation through a BYE once neither exit can advance it', () => {
  draw(FEED_IN_CHAMPIONSHIP, 16, 11, 21123326);
  play(2, 3, { winningSide: 2 });
  play(1, 7, { matchUpStatus: DOUBLE_DEFAULT });
  play(1, 4, { winningSide: 1 });
  play(3, 2, { matchUpStatus: WALKOVER, winningSide: 2 });
  play(2, 2, { matchUpStatus: DOUBLE_WALKOVER }, 'Consolation');
  play(2, 2, { matchUpStatus: DOUBLE_DEFAULT });
  expect(match('Consolation', 4, 1).drawPositions).toContain(9);
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  play(1, 2, { matchUpStatus: DOUBLE_DEFAULT });
  expect(recorded).not.toHaveBeenCalled();
  expect(match('Consolation', 4, 1)).toMatchObject({ matchUpStatus: BYE, drawPositions: [2] });
  expect(match('Consolation', 5, 1)).toMatchObject({ matchUpStatus: DOUBLE_WALKOVER, drawPositions: [] });
  expect(match('Consolation', 6, 1)).toMatchObject({ matchUpStatus: WALKOVER, drawPositions: [1] });
});

it('keys a carried walkover by the immediate feeder after its position passes two BYEs', () => {
  draw(FEED_IN_CHAMPIONSHIP, 8, 5, 20054820, false);
  play(1, 3, { matchUpStatus: WALKOVER, winningSide: 2 });
  play(2, 2, { matchUpStatus: DOUBLE_WALKOVER });
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  play(2, 1, { matchUpStatus: DOUBLE_DEFAULT });
  expect(recorded).not.toHaveBeenCalled();
  const origin = match('Main', 1, 3).matchUpId;
  const feeder = match('Consolation', 3, 1).matchUpId;
  const last = match('Consolation', 4, 1);
  expect(last.drawPositions).toEqual([1, 6]);
  expect(last.matchUpStatus).toBe(BYE);
  expect(last.sideExitProvenance).toEqual({
    [JSON.stringify(['winner', structure('Consolation').structureId, feeder])]: expect.objectContaining({
      sourceMatchUpId: origin,
      matchUpStatus: WALKOVER,
    }),
  });
});

it('a relayed exit waits beside a reservation without forwarding the empty seat again', () => {
  draw(MODIFIED_FEED_IN_CHAMPIONSHIP, 32, 32, 30030527, true);
  play(1, 3, { matchUpStatus: DOUBLE_WALKOVER });
  play(1, 16, { matchUpStatus: DEFAULTED, winningSide: 1 });
  play(1, 14, { matchUpStatus: DOUBLE_DEFAULT });
  play(1, 15, { matchUpStatus: WALKOVER, winningSide: 1 });
  expect(match('Consolation', 3, 4).drawPositions).toEqual([8]);
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  play(1, 13, { matchUpStatus: DOUBLE_WALKOVER });
  expect(recorded).not.toHaveBeenCalled();
  expect(match('Consolation', 3, 4)).toMatchObject({ matchUpStatus: WALKOVER, drawPositions: [8] });
  expect(match('Consolation', 3, 4).winningSide).toBeUndefined();
  expect(match('Consolation', 4, 2).drawPositions?.filter(Boolean) ?? []).toEqual([]);
});

it('keeps both reclaimed Compass seats unscored when a walkover closes the second pair', () => {
  draw(COMPASS, 32, 31, 20551581, true);
  play(1, 16, { matchUpStatus: DEFAULTED, winningSide: 1 }, 'East');
  play(1, 15, { matchUpStatus: DEFAULTED, winningSide: 1 }, 'East');
  play(1, 14, { matchUpStatus: WALKOVER, winningSide: 2 }, 'East');
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  play(1, 13, { matchUpStatus: WALKOVER, winningSide: 1 }, 'East');
  for (const name of ['Southeast', 'Southwest']) {
    const target = match(name, 1, 2);
    expect(target.matchUpStatus).toBe(WALKOVER);
    expect(Object.hasOwn(target, 'score')).toBe(false);
    expect(Object.hasOwn(target, 'winningSide')).toBe(false);
  }
  expect(recorded).not.toHaveBeenCalled();
});

it('refuses a positional receipt on the converging winner path before recording the cascade', () => {
  draw(FIRST_MATCH_LOSER_CONSOLATION, 16, 16, 20467840, true);
  play(1, 1, { matchUpStatus: DOUBLE_WALKOVER });
  const target = match('Main', 2, 1);
  const origin = Object.values(target.sideExitProvenance!)[0];
  target.sideExitProvenance = { 1: origin };
  const before = structuredClone(storedRecord());
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  const params = { drawId, matchUpId: match('Main', 1, 2).matchUpId, outcome: { matchUpStatus: DOUBLE_WALKOVER } };
  const result = engine.setMatchUpStatus(params);
  expect(result.error).toEqual(INVALID_VALUES);
  expect(result.info).toContain('unmigrated sideExitProvenance');
  expect(storedRecord()).toEqual(before);
  expect(drawInvariants(storedRecord())).toEqual([]);
  expect(recorded).not.toHaveBeenCalled();
  expect(engine.setMatchUpStatus({ ...params, force: true }).success).toBe(true);
  expect(recorded).not.toHaveBeenCalled();
  expect(drawInvariants(storedRecord())).toEqual([]);
  expect(match('Main', 2, 1).matchUpStatus).toBe(DOUBLE_WALKOVER);
});
