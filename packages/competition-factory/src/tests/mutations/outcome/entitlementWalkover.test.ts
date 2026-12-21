import { migrateTournamentRecord } from '@Mutate/tournaments/migrateTournamentRecord';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import fixture from '@Tests/testHarness/voluntaryConsolation.codes.json';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import * as placement from '@Mutate/matchUps/outcome/plan/directionOps';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import type { Tournament } from '@Types/tournamentTypes';

afterEach(() => {
  vi.restoreAllMocks();
});

function input() {
  const tournamentRecord = structuredClone(fixture) as unknown as Tournament;
  expect(migrateTournamentRecord({ tournamentRecord, scope: 'drawShape' }).success).toBe(true);
  const draw = tournamentRecord.events!.flatMap((e) => e.drawDefinitions ?? [])[0];
  const matches = matchUpsOf(draw.structures![0])!;
  const feeder = matches.find((m) => m.roundNumber === 1 && m.roundPosition === 1)!;
  const source = matches.find((m) => m.roundNumber === 1 && m.roundPosition === 2)!;
  const receiver = matches.find((m) => m.matchUpId === source.winnerMatchUpId)!;
  expect(feeder.matchUpStatus).toBe(DOUBLE_WALKOVER);
  expect(feeder.winnerMatchUpId).toBe(receiver.matchUpId);
  expect(receiver.matchUpStatus).toBe(WALKOVER);
  expect(receiver.sideExitProvenance).toBeUndefined();
  const { outcome } = mocks.generateOutcomeFromScoreString({ scoreString: '6-4 6-1', winningSide: 1 });
  const play = () => {
    expect(engine.setState(tournamentRecord, false).success).toBe(true);
    return engine.setMatchUpStatus({ drawId: draw.drawId, matchUpId: source.matchUpId, outcome });
  };
  return { feeder, receiver, play };
}

it('F20086-0 awards R16 match 1 before the beneficiary reaches the quarterfinal', () => {
  const { receiver, play } = input();
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  const live = vi.spyOn(writer, 'setMatchUpState');
  expect(play().success).toBe(true);
  expect(recorded).not.toHaveBeenCalled();
  expect(live).not.toHaveBeenCalled();
  const record = storedRecord();
  const matches = matchUpsOf(record.events!.flatMap((e) => e.drawDefinitions ?? [])[0].structures![0])!;
  const award = matches.find((m) => m.matchUpId === receiver.matchUpId)!;
  expect(award).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2, drawPositions: [3] });
  expect(matches.find((m) => m.matchUpId === award.winnerMatchUpId)?.drawPositions).toEqual([3]);
  expect(drawInvariants(record)).toEqual([]);
});

it('declines a missing receipt when the opposite feeder has no result', () => {
  const { feeder, play } = input();
  feeder.matchUpStatus = TO_BE_PLAYED;
  const arrivals = vi.spyOn(placement, 'planWinnerArrivals');
  play();
  expect(arrivals).toHaveReturnedWith(undefined);
  expect(arrivals.mock.results.every((result) => result.value === undefined)).toBe(true);
});

it('F17377 advances the consolation walkover winner without manufacturing a score', () => {
  const drawId = 'edges';
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 16, participantsCount: 13 }],
    nonRandom: 171,
    setState: true,
  });
  const match = (name: string, round: number, position: number) => {
    const draw = storedRecord().events![0].drawDefinitions![0];
    const structure = draw.structures!.find((s) => s.structureName === name)!;
    return matchUpsOf(structure)!.find((m) => m.roundNumber === round && m.roundPosition === position)!;
  };
  const play = (round: number, position: number, walkover = false) => {
    const outcome = { winningSide: 1, ...(walkover && { matchUpStatus: WALKOVER }) };
    const matchUpId = match('Main', round, position).matchUpId;
    expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus: true }).success).toBe(true);
  };
  play(1, 2, true);
  play(1, 4);
  play(2, 1, true);
  expect(match('Consolation', 3, 1).matchUpStatus).toBe(WALKOVER);
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  play(2, 2);
  expect(recorded).not.toHaveBeenCalled();
  const receiver = match('Consolation', 3, 1);
  expect(receiver).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2, drawPositions: [8] });
  expect(receiver).not.toHaveProperty('score');
  expect(match('Consolation', 4, 1).drawPositions).toEqual([8]);
  expect(drawInvariants(storedRecord())).toEqual([]);
});
