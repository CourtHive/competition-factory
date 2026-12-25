import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import { POLICY_OFF } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { BYE, DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { MatchUpStatusUnion } from '@Types/tournamentTypes';
import {
  FIRST_MATCH_LOSER_CONSOLATION,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FEED_IN_CHAMPIONSHIP,
  COMPASS,
  OLYMPIC,
} from '@Constants/drawDefinitionConstants';

afterEach(() => {
  vi.restoreAllMocks();
  engine.reset();
});

function competition(
  participantsCount: number,
  drawType: string = FEED_IN_CHAMPIONSHIP_TO_SF,
  drawSize = 8,
  nonRandom = 20650915,
) {
  const drawId = 'feed';
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType, drawSize, participantsCount }],
    nonRandom,
    setState: true,
  });
  const match = (name: string, round: number, position: number) => {
    const draw = storedRecord().events![0].drawDefinitions![0];
    const structure = draw.structures!.find((s) => s.structureName === name)!;
    return matchUpsOf(structure)!.find((m) => m.roundNumber === round && m.roundPosition === position)!;
  };
  const play = (
    name: string,
    round: number,
    position: number,
    decision: MatchUpStatusUnion | 1 | 2,
    propagateExitStatus = true,
    winningSide: 1 | 2 = 1,
  ) => {
    const outcome =
      typeof decision === 'number'
        ? { winningSide: decision }
        : { matchUpStatus: decision, ...(decision === WALKOVER && { winningSide }) };
    const matchUpId = match(name, round, position).matchUpId;
    expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus }).success).toBe(true);
    expect(drawInvariants(storedRecord())).toEqual([]);
  };
  return { match, play };
}

it('reserves an empty position, then passes only the exit through the new BYE', () => {
  const { play, match } = competition(7);
  play('Main', 1, 2, WALKOVER);
  play('Main', 1, 3, 1);
  play('Main', 1, 4, 1);
  play('Main', 2, 2, DOUBLE_WALKOVER);
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  play('Consolation', 1, 2, DOUBLE_DEFAULT, false);
  const final = () => match('Consolation', 3, 1);
  expect(match('Consolation', 2, 2)).toMatchObject({ matchUpStatus: DEFAULTED, drawPositions: [2] });
  expect(final()).toMatchObject({ matchUpStatus: WALKOVER, drawPositions: [2, 4] });
  expect(final()).not.toHaveProperty('winningSide');
  expect(match('Consolation', 1, 2)).not.toHaveProperty('score');
  play('Main', 2, 1, DOUBLE_WALKOVER, false);
  expect(match('Consolation', 2, 2).matchUpStatus).toBe(BYE);
  expect(final()).toMatchObject({ matchUpStatus: DOUBLE_WALKOVER, drawPositions: [4] });
  expect(final()).not.toHaveProperty('winningSide');
  const donors = Object.values(final().sideExitProvenance ?? {}).map((mark) => mark?.sourceMatchUpId);
  expect(donors.sort()).toEqual([match('Main', 1, 2).matchUpId, match('Consolation', 1, 2).matchUpId].sort());
  expect(recorded).not.toHaveBeenCalled();
});

it('keeps a fed loser seat a BYE when ordinary loser links propagate the exit', () => {
  const { play, match } = competition(8);
  engine.attachPolicies({ policyDefinitions: POLICY_OFF });
  play('Main', 1, 1, 2);
  play('Main', 1, 2, 1);
  play('Main', 1, 3, WALKOVER);
  play('Main', 1, 4, 2);
  play('Consolation', 1, 1, 2);
  play('Main', 2, 1, DOUBLE_DEFAULT);
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  play('Main', 2, 2, DOUBLE_WALKOVER);
  expect(match('Main', 3, 1).matchUpStatus).toBe(DOUBLE_WALKOVER);
  expect(match('Consolation', 2, 1)).toMatchObject({ matchUpStatus: BYE, drawPositions: [1, 4] });
  expect(match('Consolation', 3, 1).drawPositions).toEqual([4, 6]);
  expect(recorded).not.toHaveBeenCalled();
});

it.each([DOUBLE_DEFAULT, DOUBLE_WALKOVER])('omits empty result keys on the %s and its BYE relay', (status) => {
  const drawId = 'relay';
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawSize: 8, participantsCount: 7, seedsCount: 1, idPrefix: 'match' }],
    nonRandom: 1,
    setState: true,
  });
  const structure = () => storedRecord().events![0].drawDefinitions![0].structures![0];
  const match = (id: string) => matchUpsOf(structure())!.find((m) => m.matchUpId === id)!;
  const { validActions } = engine.positionActions({ drawId, structureId: structure().structureId, drawPosition: 1 });
  const { method, payload } = validActions.find((action) => action.type === BYE);
  expect(engine[method](payload).success).toBe(true);
  for (const matchUpId of ['match-1-3', 'match-1-4', 'match-2-2']) {
    expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome: { winningSide: 1 } }).success).toBe(true);
    expect(drawInvariants(storedRecord())).toEqual([]);
  }
  expect(match('match-2-1').matchUpStatus).toBe(BYE);
  const ids = ['match-1-2', 'match-2-1', 'match-3-1'];
  // Older stored draws can have own undefined values even before the first result.
  for (const id of ids.slice(0, 2)) Object.assign(match(id), { winningSide: undefined, score: undefined });
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  expect(engine.setMatchUpStatus({ drawId, matchUpId: ids[0], outcome: { matchUpStatus: status } }).success).toBe(true);
  expect(recorded).not.toHaveBeenCalled();
  expect(match(ids[1]).matchUpStatus).toBe(BYE);
  expect(match(ids[1]).sideExitProvenance).toBeDefined();
  expect(match(ids[2]).matchUpStatus).toBe(status === DOUBLE_DEFAULT ? DEFAULTED : WALKOVER);
  for (const id of ids.slice(0, 2)) {
    expect.soft(Object.hasOwn(match(id), 'winningSide'), id).toBe(false);
    expect.soft(Object.hasOwn(match(id), 'score'), id).toBe(false);
  }
  expect(drawInvariants(storedRecord())).toEqual([]);
});

it('closes the same unoccupied reservation through all four consolation rounds', () => {
  const { play, match } = competition(16, FIRST_MATCH_LOSER_CONSOLATION, 16, 16);
  for (let i = 1; i < 8; i++) play('Main', 1, i, DOUBLE_DEFAULT);
  const final = () => match('Consolation', 4, 1);
  expect(final().drawPositions).toContain(12);
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  play('Main', 1, 8, DOUBLE_DEFAULT);
  for (const [round, position] of [
    [1, 4],
    [2, 4],
    [3, 2],
    [4, 1],
  ]) {
    const at = match('Consolation', round, position);
    expect(at.matchUpStatus).toBe(BYE);
    expect(at.drawPositions).toContain(12);
    expect(at).not.toHaveProperty('winningSide');
  }
  expect(recorded).not.toHaveBeenCalled();
});

it('passes the collapsed walkover past the surviving BYE even when the last request is a default', () => {
  const { play, match } = competition(30, OLYMPIC, 32, 20609643);
  engine.attachPolicies({ policyDefinitions: POLICY_OFF });
  play('East', 1, 2, 2);
  play('East', 1, 3, DOUBLE_WALKOVER);
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  play('East', 1, 4, DOUBLE_DEFAULT, false);
  const donor = match('West', 1, 2);
  expect(donor.matchUpStatus).toBe(DOUBLE_WALKOVER);
  for (const [round, status] of [
    [1, BYE],
    [2, WALKOVER],
  ] as const) {
    const at = match('South', round, 1);
    expect(at.matchUpStatus).toBe(status);
    expect(at).not.toHaveProperty('winningSide');
    expect(Object.values(at.sideExitProvenance ?? {})).toEqual([
      expect.objectContaining({
        sourceMatchUpId: donor.matchUpId,
        matchUpStatus: WALKOVER,
        previousMatchUpStatus: DOUBLE_WALKOVER,
      }),
    ]);
  }
  expect(recorded).not.toHaveBeenCalled();
});

it('replaces the expired BYE reservation and retracts only the position it sent on', () => {
  const { play, match } = competition(32, OLYMPIC, 32, 21036479);
  engine.attachPolicies({ policyDefinitions: POLICY_OFF });
  play('East', 1, 9, DOUBLE_WALKOVER);
  play('East', 1, 15, DOUBLE_WALKOVER);
  play('East', 1, 12, DOUBLE_WALKOVER);
  expect(match('South', 2, 2)).toMatchObject({ matchUpStatus: BYE, drawPositions: [6, 7] });
  expect(match('South', 3, 1).drawPositions).toContain(7);
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  play('East', 1, 10, DOUBLE_WALKOVER);
  expect(match('South', 2, 2)).toMatchObject({ matchUpStatus: WALKOVER, drawPositions: [5, 7] });
  expect(match('South', 3, 1).drawPositions ?? []).not.toContain(7);
  expect(recorded).not.toHaveBeenCalled();
});

it('keeps the exit beside a standing fed BYE and combines it with an earlier carry', () => {
  const { play, match } = competition(5, FEED_IN_CHAMPIONSHIP, 8, 20753100);
  engine.attachPolicies({ policyDefinitions: POLICY_OFF });
  play('Main', 1, 2, WALKOVER, true, 2);
  play('Main', 2, 2, DOUBLE_WALKOVER);
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  play('Main', 2, 1, DOUBLE_WALKOVER, false);
  const held = match('Consolation', 2, 2);
  expect(held).toMatchObject({ matchUpStatus: BYE, drawPositions: [3, 6] });
  expect(Object.values(held.sideExitProvenance ?? {})).toEqual([
    expect.objectContaining({ sourceMatchUpId: match('Main', 2, 1).matchUpId }),
  ]);
  expect(match('Consolation', 3, 1)).toMatchObject({ matchUpStatus: DOUBLE_WALKOVER, drawPositions: [3, 5] });
  expect(recorded).not.toHaveBeenCalled();
});

it.each([1, 2])('sends the same walkover down both links when East match %i defaults last', (last) => {
  const { play, match } = competition(8, COMPASS, 8, 9000230);
  engine.attachPolicies({ policyDefinitions: POLICY_OFF });
  play('East', 1, 3 - last, DOUBLE_WALKOVER);
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  play('East', 1, last, DOUBLE_DEFAULT);
  const donor = match('West', 1, 1);
  expect(donor.matchUpStatus).toBe(DOUBLE_WALKOVER);
  for (const target of [match('West', 2, 1), match('South', 1, 1)]) {
    expect(target.matchUpStatus).toBe(WALKOVER);
    expect(target).not.toHaveProperty('winningSide');
    expect(Object.values(target.sideExitProvenance ?? {})).toEqual([
      expect.objectContaining({
        sourceMatchUpId: donor.matchUpId,
        previousMatchUpStatus: DOUBLE_WALKOVER,
        matchUpStatus: WALKOVER,
      }),
    ]);
  }
  expect(recorded).not.toHaveBeenCalled();
});
