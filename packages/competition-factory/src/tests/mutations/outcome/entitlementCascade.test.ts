import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import { POLICY_OFF } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { COMPASS, FEED_IN_CHAMPIONSHIP_TO_SF, FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { BYE, DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { MatchUpStatusUnion } from '@Types/tournamentTypes';
import { DOUBLES, SINGLES } from '@Constants/matchUpTypes';

afterEach(() => {
  vi.restoreAllMocks();
  engine.reset();
  setClock();
});

const drawId = 'double-cascade';
function draw(
  drawType: string,
  drawSize: number,
  count: number,
  seed: number,
  off = false,
  eventType: string = SINGLES,
) {
  setClock('2026-10-25T00:00:00.000Z');
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawType, drawId, drawSize, participantsCount: count, eventType }],
    ...(off && { policyDefinitions: POLICY_OFF }),
    nonRandom: seed,
    setState: true,
  });
}

function structure(name: string) {
  return storedRecord().events![0].drawDefinitions![0].structures!.find((s) => s.structureName === name)!;
}

function at(name: string, round: number, position: number) {
  return matchUpsOf(structure(name))!.find((m) => m.roundNumber === round && m.roundPosition === position)!;
}

function play(
  name: string,
  round: number,
  position: number,
  outcome: { winningSide?: 1 | 2; matchUpStatus?: MatchUpStatusUnion },
  propagateRetirementAsExit = false,
) {
  const matchUpId = at(name, round, position).matchUpId;
  const result = engine.setMatchUpStatus({
    drawId,
    matchUpId,
    outcome,
    propagateExitStatus: true,
    propagateRetirementAsExit,
  });
  expect(result.success).toBe(true);
  expect(drawInvariants(storedRecord())).toEqual([]);
}

function double(
  name: string,
  round: number,
  position: number,
  matchUpStatus: typeof DOUBLE_DEFAULT | typeof DOUBLE_WALKOVER,
) {
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  play(name, round, position, { matchUpStatus });
  expect(recorded).not.toHaveBeenCalled();
  const source = at(name, round, position);
  expect(source.matchUpStatus).toBe(matchUpStatus);
  expect(source).not.toHaveProperty('score');
  expect(source).not.toHaveProperty('winningSide');
}

it.each([SINGLES, DOUBLES])('keeps the retired donor through two %s BYEs', (eventType) => {
  draw(FIRST_MATCH_LOSER_CONSOLATION, 16, 16, 1, false, eventType);
  play('Main', 1, 2, { matchUpStatus: RETIRED, winningSide: 2 }, true);
  const sourceMatchUpId = at('Main', 1, 2).matchUpId;
  double('Main', 1, 1, DOUBLE_DEFAULT);
  for (const round of [1, 2, 3]) {
    const receiver = at('Consolation', round, 1);
    expect(receiver.matchUpStatus).toBe(round === 3 ? WALKOVER : BYE);
    expect(Object.values(receiver.sideExitProvenance!)).toStrictEqual([
      { sourceMatchUpId, previousMatchUpStatus: RETIRED, matchUpStatus: WALKOVER },
    ]);
    expect(receiver).not.toHaveProperty('winningSide');
    expect(receiver).not.toHaveProperty('score');
  }
});

it('sends no loser from the pending West relay to Southwest', () => {
  draw(COMPASS, 32, 24, 101268, true);
  play('East', 1, 15, { matchUpStatus: DOUBLE_DEFAULT });
  play('East', 1, 13, { winningSide: 1 });
  play('East', 1, 11, { winningSide: 1, matchUpStatus: DEFAULTED });
  play('East', 1, 9, { matchUpStatus: DOUBLE_WALKOVER });
  const before = structuredClone(structure('Southwest'));
  double('East', 1, 2, DOUBLE_WALKOVER);
  expect(at('West', 1, 1).matchUpStatus).toBe(BYE);
  expect(at('West', 2, 1).matchUpStatus).toBe(WALKOVER);
  expect(at('West', 2, 1)).not.toHaveProperty('winningSide');
  expect(structure('Southwest')).toStrictEqual(before);
});

it('advances the opponent of a held exit on the same call', () => {
  draw(FEED_IN_CHAMPIONSHIP_TO_SF, 16, 11, 20473821, true);
  play('Main', 1, 5, { winningSide: 2 });
  play('Main', 1, 7, { matchUpStatus: DOUBLE_WALKOVER });
  play('Main', 2, 3, { winningSide: 1, matchUpStatus: WALKOVER });
  play('Main', 3, 2, { winningSide: 1 });
  play('Main', 1, 2, { winningSide: 1, matchUpStatus: WALKOVER });
  play('Main', 2, 2, { winningSide: 2, matchUpStatus: WALKOVER });
  double('Main', 2, 1, DOUBLE_WALKOVER);
  expect(at('Main', 3, 1)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2, drawPositions: [7] });
  expect(at('Main', 4, 1).drawPositions).toContain(7);
});

it('names both feeders when an awarded walkover meets a pending default', () => {
  draw(FEED_IN_CHAMPIONSHIP_TO_SF, 8, 8, 20493725);
  play('Main', 1, 1, { winningSide: 2 });
  play('Main', 1, 2, { winningSide: 1, matchUpStatus: RETIRED });
  play('Main', 1, 3, { winningSide: 1, matchUpStatus: WALKOVER });
  play('Main', 2, 1, { winningSide: 1 });
  play('Consolation', 1, 1, { matchUpStatus: DOUBLE_DEFAULT });
  double('Main', 1, 4, DOUBLE_WALKOVER);
  const final = at('Consolation', 3, 1);
  expect(final).toMatchObject({ matchUpStatus: DEFAULTED, winningSide: 2 });
  expect(Object.values(final.sideExitProvenance!)).toEqual(
    expect.arrayContaining([
      {
        sourceMatchUpId: at('Consolation', 1, 1).matchUpId,
        previousMatchUpStatus: DOUBLE_DEFAULT,
        matchUpStatus: DEFAULTED,
      },
      { sourceMatchUpId: at('Consolation', 2, 2).matchUpId, previousMatchUpStatus: WALKOVER },
    ]),
  );
});
