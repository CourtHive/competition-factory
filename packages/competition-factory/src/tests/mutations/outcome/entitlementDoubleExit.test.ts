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
import { FEED_IN_CHAMPIONSHIP_TO_SF } from '@Constants/drawDefinitionConstants';
import type { MatchUpStatusUnion } from '@Types/tournamentTypes';

afterEach(() => {
  vi.restoreAllMocks();
  engine.reset();
});

function competition(participantsCount: number) {
  const drawId = 'feed';
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: FEED_IN_CHAMPIONSHIP_TO_SF, drawSize: 8, participantsCount }],
    nonRandom: 20650915,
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
  ) => {
    const outcome =
      typeof decision === 'number'
        ? { winningSide: decision }
        : { matchUpStatus: decision, ...(decision === WALKOVER && { winningSide: 1 }) };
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
