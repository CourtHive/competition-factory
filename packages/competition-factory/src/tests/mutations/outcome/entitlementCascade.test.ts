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
import { BYE, DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { MatchUpStatusUnion } from '@Types/tournamentTypes';
import { DOUBLES, SINGLES } from '@Constants/matchUpTypes';
import {
  COMPASS,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FIRST_MATCH_LOSER_CONSOLATION,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
} from '@Constants/drawDefinitionConstants';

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

it('keeps a local default when a produced walkover reaches the opposite seat (F18566)', () => {
  draw(MODIFIED_FEED_IN_CHAMPIONSHIP, 16, 13, 9700096);
  play('Main', 1, 7, { winningSide: 1 });
  play('Main', 1, 2, { winningSide: 2, matchUpStatus: DEFAULTED });
  play('Main', 2, 1, { winningSide: 2, matchUpStatus: WALKOVER });
  play('Consolation', 3, 2, { winningSide: 1, matchUpStatus: DEFAULTED });
  play('Main', 1, 5, { winningSide: 1, matchUpStatus: WALKOVER });
  play('Main', 1, 4, { winningSide: 1 });
  play('Main', 2, 2, { winningSide: 1, matchUpStatus: DEFAULTED });
  const target = () => at('Consolation', 3, 2);
  expect(target().matchUpStatus).toBe(DEFAULTED);
  expect(target()).not.toHaveProperty('winningSide');
  const record = vi.spyOn(recording, 'recordWholeCall');
  play('Main', 1, 3, { winningSide: 1, matchUpStatus: WALKOVER });
  expect(record).not.toHaveBeenCalled();
  expect(at('Main', 1, 3)).not.toHaveProperty('score');
  expect(target().matchUpStatus).toBe(DOUBLE_WALKOVER);
  expect(target()).not.toHaveProperty('winningSide');
  expect(Object.values(target().sideExitProvenance!)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ matchUpStatus: DEFAULTED, sourceMatchUpId: target().matchUpId }),
      expect.objectContaining({ matchUpStatus: WALKOVER, sourceMatchUpId: at('Consolation', 2, 3).matchUpId }),
    ]),
  );
  expect(at('Consolation', 4, 1).drawPositions ?? []).not.toContain(11);
});

it('relays the collapsed walkover, including through a BYE, when a default arrives last (F20932)', () => {
  draw(COMPASS, 32, 31, 20551581, true);
  for (const position of [9, 10]) play('East', 1, position, { winningSide: 1, matchUpStatus: DEFAULTED });
  play('East', 1, 13, { winningSide: 1, matchUpStatus: WALKOVER });
  play('East', 1, 14, { winningSide: 2, matchUpStatus: WALKOVER });
  play('East', 1, 15, { winningSide: 1, matchUpStatus: DEFAULTED });
  const record = vi.spyOn(recording, 'recordWholeCall');
  play('East', 1, 16, { winningSide: 1, matchUpStatus: DEFAULTED });
  expect(record).not.toHaveBeenCalled();
  const south = at('South', 1, 4);
  expect(south.matchUpStatus).toBe(DOUBLE_WALKOVER);
  for (const match of [at('Southeast', 1, 2), at('Southeast', 2, 1)]) {
    expect(match.matchUpStatus).toBe(match.roundNumber === 1 ? BYE : WALKOVER);
    expect(match).not.toHaveProperty('winningSide');
    expect(Object.values(match.sideExitProvenance!)).toEqual([
      { matchUpStatus: WALKOVER, previousMatchUpStatus: DOUBLE_WALKOVER, sourceMatchUpId: south.matchUpId },
    ]);
  }
});

it('keeps the winner receipt beside a relayed double and accepts a same-winner correction (20483976)', () => {
  draw(FIRST_MATCH_LOSER_CONSOLATION, 16, 13, 20483976);
  play('Main', 1, 5, { winningSide: 1 });
  play('Main', 1, 6, { winningSide: 1 });
  play('Consolation', 1, 3, { matchUpStatus: DOUBLE_WALKOVER });
  play('Main', 1, 7, { winningSide: 1, matchUpStatus: DEFAULTED });
  const record = vi.spyOn(recording, 'recordWholeCall');
  play('Main', 2, 4, { winningSide: 1 });
  const arrival = () => at('Consolation', 3, 2);
  const prior = structuredClone(arrival());
  expect(Object.values(prior.sideExitProvenance!)).toEqual(
    expect.arrayContaining([
      {
        matchUpStatus: WALKOVER,
        previousMatchUpStatus: DOUBLE_WALKOVER,
        sourceMatchUpId: at('Consolation', 1, 3).matchUpId,
      },
      { previousMatchUpStatus: DEFAULTED, sourceMatchUpId: at('Consolation', 2, 4).matchUpId },
    ]),
  );
  const change = engine.setMatchUpStatus({
    matchUpId: at('Main', 1, 6).matchUpId,
    drawId,
    allowChangePropagation: true,
    propagateExitStatus: true,
    outcome: { winningSide: 1, matchUpStatus: RETIRED, score: { sets: [{ side1Score: 6, side2Score: 3 }] } },
  });
  expect(change.success).toBe(true);
  expect(drawInvariants(storedRecord())).toEqual([]);
  expect(record).not.toHaveBeenCalled();
  expect(arrival()).toStrictEqual(prior);
});
