import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import mocksEngine from '@Assemblies/engines/mock';
import { afterEach, expect, it, vi } from 'vitest';
import engine from '@Engines/syncEngine';

// constants and types
import { DOUBLE_DEFAULT, TO_BE_PLAYED, WALKOVER, DEFAULTED } from '@Constants/matchUpStatusConstants';
import { CONTAINER, PAGE_PLAYOFF } from '@Constants/drawDefinitionConstants';
import type { MatchUp } from '@Types/tournamentTypes';
import { TEAM } from '@Constants/eventConstants';

afterEach(() => vi.restoreAllMocks());

const drawId = 'withdraw-linked-award';

function setup(team = false) {
  const profile = team ? { eventType: TEAM, tieFormat: resolveTieFormat('DOMINANT_DUO') } : {};
  const generated = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: PAGE_PLAYOFF, drawSize: 4, participantsCount: 4, ...profile }],
    nonRandom: 400101,
    setState: true,
  });
  expect(generated.success).toBe(true);
  expect(drawInvariants(storedRecord())).toEqual([]);
  if (team) {
    const before = structuredClone(storedRecord());
    expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
    expect(drawInvariants(storedRecord(), before)).toEqual([]);
  }
}

function at(name: string) {
  const structure = storedRecord().events![0].drawDefinitions![0].structures!.find((s) => s.structureName === name);
  if (!structure || structure.structureType === CONTAINER) throw Error(name);
  return { match: structure.matchUps![0], assignments: structure.positionAssignments! };
}

function occupants(name: string) {
  const { match, assignments } = at(name);
  return match.drawPositions?.map((position) => assignments.find((a) => a.drawPosition === position)?.participantId);
}

function put(name: string, outcome: Pick<MatchUp, 'winningSide' | 'matchUpStatus' | 'score'>, propagate = true) {
  const before = structuredClone(storedRecord());
  const result = playFixtureResult({
    matchUpId: at(name).match.matchUpId,
    drawId,
    outcome,
    propagateExitStatus: propagate,
    allowChangePropagation: propagate,
  });
  expect(result.success).toBe(true);
  // The empty key is pinned separately in the TEAM transition survey.
  const second = at('Qualifier 2').match.matchUpId;
  const violations = drawInvariants(storedRecord(), before);
  expect(
    violations.filter((v) => {
      if (v.sideNumber !== 2) return true;
      if (name === 'Qualifier 1' && v.matchUpId === second)
        return v.rule !== 'undefined-key' || v.detail !== 'matchUp.sides[1].lineUp';
      return true;
    }),
  ).toEqual([]);
}

const clear = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] } } satisfies Pick<MatchUp, 'matchUpStatus' | 'score'>;

it.each([
  [WALKOVER, 1, true],
  [WALKOVER, 2, true],
  [WALKOVER, 2, false],
  [DEFAULTED, 1, false],
] as const)('a waiting %s reopens when Eliminator side %i leaves (TEAM %s)', (matchUpStatus, winningSide, team) => {
  setup(team);
  put('Qualifier 1', { matchUpStatus, winningSide: 2 });
  const record = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const pending = at('Qualifier 2').match;
  const receipt = structuredClone(pending.sideExitProvenance);
  const waiting = occupants('Qualifier 2');
  expect(waiting?.[1]).toBeUndefined();
  const finalists = occupants('Final');
  expect(pending.matchUpStatus).toBe(matchUpStatus);
  expect(pending.winningSide).toBeUndefined();
  expect(receipt).toBeDefined();
  const arriving = occupants('Eliminator')![winningSide - 1];
  expect(arriving).toBeTruthy();
  put('Eliminator', { winningSide });
  expect(at('Qualifier 2').match.winningSide).toBe(2);
  expect(occupants('Final')).toContain(arriving);
  put('Eliminator', clear);
  expect(record).not.toHaveBeenCalled();
  const reopened = at('Qualifier 2').match;
  expect(reopened.matchUpStatus).toBe(matchUpStatus);
  expect(reopened).not.toHaveProperty('winningSide');
  expect(reopened.sideExitProvenance).toStrictEqual(receipt);
  expect(occupants('Qualifier 2')).toEqual(waiting);
  expect(occupants('Final')).toEqual(finalists);
  put('Eliminator', { winningSide: 3 - winningSide });
  expect(at('Qualifier 2').match.winningSide).toBe(2);
  expect(occupants('Final')).toContain(occupants('Eliminator')![2 - winningSide]);
  expect(record).not.toHaveBeenCalled();
});

it.each([1, 2] as const)('keeps side %i on its linked seat through either arrival order', (winningSide) => {
  for (const first of ['Qualifier 1', 'Eliminator']) {
    setup();
    const record = vi.spyOn(recording, 'recordWholeCall').mockClear();
    const qualifiers = occupants('Qualifier 1')!;
    const winner = occupants('Eliminator')![winningSide - 1];
    const loser = qualifiers[2 - winningSide];
    const finalist = qualifiers[winningSide - 1];
    expect(new Set([winner, loser, finalist]).size).toBe(3);
    const qualifierFirst = first === 'Qualifier 1';
    const seats = qualifierFirst ? [loser, winner] : [winner, loser];
    put(first, { winningSide });
    expect(occupants('Qualifier 2')).toStrictEqual([seats[0], undefined]);
    put(qualifierFirst ? 'Eliminator' : 'Qualifier 1', { winningSide });
    expect(occupants('Qualifier 2')).toStrictEqual(seats);
    put('Qualifier 2', { winningSide });
    expect(occupants('Final')).toStrictEqual([finalist, seats[winningSide - 1]]);
    put('Qualifier 2', clear);
    expect(occupants('Final')).toStrictEqual([finalist, undefined]);
    put('Eliminator', clear);
    expect(occupants('Qualifier 2')).toStrictEqual(qualifierFirst ? [loser, undefined] : [undefined, loser]);
    expect(occupants('Final')).toStrictEqual([finalist, undefined]);
    expect(record).not.toHaveBeenCalled();
  }
});

it('withdraws the award when the arriving result is replaced with a double default', () => {
  setup();
  put('Qualifier 1', { matchUpStatus: WALKOVER, winningSide: 2 });
  const finalists = occupants('Final');
  put('Eliminator', { winningSide: 2 });
  expect(at('Qualifier 2').match.winningSide).toBe(2);
  put('Eliminator', { matchUpStatus: DOUBLE_DEFAULT });
  expect(at('Qualifier 2').match).not.toHaveProperty('winningSide');
  expect(occupants('Final')).toEqual(finalists);
});

it('does not award Qualifier 2 with propagation off', () => {
  setup();
  const record = vi.spyOn(recording, 'recordWholeCall').mockClear();
  put('Qualifier 1', { matchUpStatus: WALKOVER, winningSide: 2 }, false);
  put('Eliminator', { winningSide: 1 }, false);
  expect(at('Qualifier 2').match.matchUpStatus).toBe(TO_BE_PLAYED);
  put('Eliminator', clear, false);
  expect(record).not.toHaveBeenCalled();
  expect(at('Qualifier 2').match.matchUpStatus).toBe(TO_BE_PLAYED);
  expect(at('Qualifier 2').match).not.toHaveProperty('winningSide');
});
