import { drawInvariants, type DrawViolation } from '@Tests/testHarness/outcome/drawInvariants';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { getTournamentRecords } from '@Global/state/globalState';
import { beforeAll, describe, expect, it } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { DOUBLE_WALKOVER, RETIRED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { MatchUp, Tournament } from '@Types/tournamentTypes';
import { SINGLES, TEAM } from '@Constants/eventConstants';
import {
  ADAPTIVE,
  COMPASS,
  CONTAINER,
  DOUBLE_ELIMINATION,
  FIRST_MATCH_LOSER_CONSOLATION,
  PAGE_PLAYOFF,
  PLAYOFF,
  ROUND_ROBIN_WITH_PLAYOFF,
} from '@Constants/drawDefinitionConstants';

const drawId = 'check-dual-seats';
const duo = 'DOMINANT_DUO';
const d3 = 'COLLEGE_D3';
const college = 'USTA_COLLEGE';
type Format = typeof duo | typeof d3 | typeof college;
function raw() {
  return Object.values(getTournamentRecords())[0] as Tournament;
}
const structures = () => raw().events![0].drawDefinitions![0].structures!;

function fresh(drawType: string, participantsCount: number, attach = true, tie: Format = duo) {
  const group = drawType === ROUND_ROBIN_WITH_PLAYOFF;
  const structureOptions = {
    groupSize: 4,
    playoffGroups: [
      { finishingPositions: [1, 2], structureName: 'Gold', drawType: PLAYOFF },
      { finishingPositions: [3, 4], structureName: 'Silver', drawType: PLAYOFF },
    ],
  };
  const result = mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        drawType,
        drawSize: participantsCount <= 4 ? 4 : 8,
        participantsCount,
        drawId,
        eventType: TEAM,
        tieFormat: resolveTieFormat(tie),
        ...(group ? { structureOptions } : {}),
      },
    ],
    nonRandom: 400101,
    setState: true,
  });
  expect(result.success).toBe(true);
  expect(drawInvariants(raw())).toEqual([]);
  if (attach) {
    const setup = generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true });
    expect(setup.success).toBe(true);
    expect(drawInvariants(raw())).toEqual([]);
  }
}

type Address = [structure: string, round: number, position: number];
function at([name, round, position]: Address) {
  const s = structures().find((s) => s.structureName === name);
  if (!s || s.structureType === CONTAINER) throw Error(name);
  const match = s.matchUps?.find((m) => m.roundNumber === round && m.roundPosition === position);
  if (!match) throw Error([name, round, position].join('/'));
  return match;
}
function singles(m: MatchUp) {
  return m.tieMatchUps!.filter((l) => l.matchUpType === SINGLES);
}
const one = { winningSide: 1 };
const two = { winningSide: 2 };
const clear = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] } };
const walkover = { matchUpStatus: WALKOVER, winningSide: 1 };
const double = { matchUpStatus: DOUBLE_WALKOVER };

function put(match: MatchUp, outcome: typeof one | typeof clear | typeof walkover | typeof double = one) {
  const before = structuredClone(raw());
  const result = engine.setMatchUpStatus({
    drawId,
    matchUpId: match.matchUpId,
    outcome,
    propagateExitStatus: true,
    propagateRetirementAsExit: true,
  });
  expect(result.success).toBe(true);
  return drawInvariants(raw(), before);
}

function enter(address: Address, outcome: Parameters<typeof put>[1] = one) {
  expect(put(at(address), outcome)).toEqual([]);
}

function remove(address: Address) {
  const line = singles(at(address))[0];
  const { matchUp } = engine.findMatchUp({ drawId, matchUpId: line.matchUpId });
  const participantId = matchUp?.sides?.find((s) => s.participantId)?.participantId;
  expect(participantId).toBeTruthy();
  const before = structuredClone(raw());
  expect(engine.removeTieMatchUpParticipantId({ drawId, tieMatchUpId: line.matchUpId, participantId }).success).toBe(
    true,
  );
  return drawInvariants(raw(), before);
}

// Keep setup and acceptance assertions outside it.fails. A changed fixture or a refused call
// must fail the suite. When this violation disappears, the unexpected pass forces removal of the marker.
function witness(
  title: string,
  rule: string,
  build: () => { target: Address; violations: DrawViolation[]; path?: string },
) {
  describe(title, () => {
    let hits: DrawViolation[];
    beforeAll(() => {
      const { target, violations, path } = build();
      const id = at(target).matchUpId;
      hits = violations.filter((v) => v.matchUpId === id && v.rule === rule && (!path || v.detail.endsWith(path)));
    });
    it.fails(rule, () => expect(hits).toEqual([]));
  });
}

const east: Address = ['East', 1, 1];
const west: Address = ['West', 1, 1];
const eliminator: Address = ['Eliminator', 1, 1];
const qualifier: Address = ['Qualifier 1', 1, 1];
const second: Address = ['Qualifier 2', 1, 1];
const main: Address = ['Main', 2, 1];
const final: Address = ['Main', 3, 1];
const decider: Address = ['Decider', 1, 1];

function expectDefinedSides(violations: DrawViolation[]) {
  expect(violations.filter((v) => v.rule === 'undefined-key')).toEqual([]);
}

it('scoring a dual without default lineups', () => {
  fresh(COMPASS, 8, false);
  expectDefinedSides(put(at(east)));
  expect(at(east).sides?.map((side) => side.sideNumber)).toEqual([1, 2]);
});
it('a propagated exit opposite an empty seat', () => {
  fresh(COMPASS, 6);
  expectDefinedSides(put(at(['East', 1, 2]), walkover));
});
witness('the vacant side of an adaptive feed', 'side-number', () => {
  fresh(ADAPTIVE, 7);
  const violations = put(at(['East', 1, 2]), walkover);
  const sides = at(['West', 2, 1]).sides;
  expect(sides).toHaveLength(2);
  expect(sides?.[0]).toMatchObject({ sideNumber: 1, drawPosition: 2, displaySideNumber: 1 });
  expect(sides?.[0].lineUp?.length).toBeGreaterThan(0);
  expect(sides?.[1]).toStrictEqual({});
  return { target: ['West', 2, 1], violations };
});
it('the empty position opposite a first-match loser', () => {
  fresh(FIRST_MATCH_LOSER_CONSOLATION, 5, true, d3);
  expectDefinedSides(put(at(['Main', 2, 1]), walkover));
});
it('assigning a single player without defaults', () => {
  fresh(COMPASS, 8, false);
  const t = raw().participants!.find((p) => p.participantId === eastOwner());
  const before = structuredClone(raw());
  const result = engine.assignTieMatchUpParticipantId({
    drawId,
    tieMatchUpId: singles(at(east))[0].matchUpId,
    participantId: t!.individualParticipantIds![0],
    teamParticipantId: t!.participantId,
  });
  expect(result.success).toBe(true);
  expectDefinedSides(drawInvariants(raw(), before));
});
function eastOwner() {
  const s = structures().find((s) => s.structureName === 'East');
  if (!s || s.structureType === CONTAINER) throw Error('East');
  return s.positionAssignments?.find((a) => a.drawPosition === 1)?.participantId;
}

it('removing a player on the arriving team', () => {
  fresh(COMPASS, 8);
  enter(east);
  expectDefinedSides(remove(west));
});
function lineUpAt(address: Address, sideNumber: number) {
  return at(address).sides?.find((s) => s.sideNumber === sideNumber)?.lineUp;
}

it('clearing the Eliminator releases its lineup in Qualifier 2', () => {
  fresh(PAGE_PLAYOFF, 4);
  enter(eliminator, two);
  expect(lineUpAt(second, 1)?.length).toBeGreaterThan(0);
  enter(eliminator, clear);
  expect(lineUpAt(second, 1)).toBeUndefined();
});
it('clearing Qualifier 1 releases its lineup in the Final', () => {
  fresh(PAGE_PLAYOFF, 4);
  enter(qualifier);
  expect(lineUpAt(['Final', 1, 1], 1)?.length).toBeGreaterThan(0);
  enter(qualifier, clear);
  expect(lineUpAt(['Final', 1, 1], 1)).toBeUndefined();
});
it('clearing the second arrival in Qualifier 2 releases its lineup', () => {
  fresh(PAGE_PLAYOFF, 4);
  enter(qualifier);
  enter(eliminator);
  expect(lineUpAt(second, 2)?.length).toBeGreaterThan(0);
  enter(eliminator, clear);
  expect(lineUpAt(second, 2)).toBeUndefined();
});
it('clearing Qualifier 2 releases the second lineup in the Final', () => {
  fresh(PAGE_PLAYOFF, 4);
  enter(qualifier);
  enter(eliminator);
  enter(second);
  expect(lineUpAt(['Final', 1, 1], 2)?.length).toBeGreaterThan(0);
  enter(second, clear);
  expect(lineUpAt(['Final', 1, 1], 2)).toBeUndefined();
});
it('a deciding line keeps each lineup with the team seated in Qualifier 2', () => {
  fresh(PAGE_PLAYOFF, 4);
  enter(eliminator, two);
  expect(put(singles(at(qualifier))[0], two)).toEqual([]);
  expect(put(singles(at(qualifier))[1], two)).toEqual([]);
  expect(at(second).sides?.map((s) => s.lineUp?.length)).toEqual([expect.any(Number), expect.any(Number)]);
});

function reachFinal(count = 3) {
  fresh(DOUBLE_ELIMINATION, count, true, d3);
  if (count === 4) enter(['Main', 1, 1]);
  enter(['Main', 1, 2]);
  enter(main);
}
witness('changing a lineup while the Backdraw winner is still unknown', 'side-number', () => {
  reachFinal();
  return { target: final, violations: remove(final) };
});
it('changing the only lineup in the Backdraw final', () => {
  reachFinal(4);
  expectDefinedSides(remove(['Backdraw', 2, 1]));
});
it('replacing a double walkover releases the Decider lineup', () => {
  fresh(DOUBLE_ELIMINATION, 3, true, d3);
  enter(['Main', 1, 2]);
  enter(main, double);
  expect(lineUpAt(decider, 2)?.length).toBeGreaterThan(0);
  enter(main);
  expect(lineUpAt(decider, 2)).toBeUndefined();
});
it('replacing a Backdraw double walkover releases the Decider lineup', () => {
  reachFinal();
  const back: Address = ['Backdraw', 2, 1];
  enter(back, double);
  expect(lineUpAt(decider, 2)?.length).toBeGreaterThan(0);
  enter(back);
  expect(lineUpAt(decider, 2)).toBeUndefined();
});
it('clearing the final releases the winning lineup in the Decider', () => {
  reachFinal();
  enter(['Backdraw', 2, 1]);
  enter(final);
  expect(lineUpAt(decider, 1)?.length).toBeGreaterThan(0);
  enter(final, clear);
  expect(lineUpAt(decider, 1)).toBeUndefined();
});

function scoreRetirement(reload: boolean) {
  const generated = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: COMPASS, drawSize: 8, participantsCount: 8 }],
    nonRandom: 400101,
    setState: true,
  });
  expect(generated.success).toBe(true);
  expect(drawInvariants(raw())).toEqual([]);
  // The mock score includes empty tiebreak keys when the engine has disabled deep copying.
  if (reload) {
    expect(engine.setState(structuredClone(raw()), false).success).toBe(true);
    expect(drawInvariants(raw())).toEqual([]);
  }
  const { outcome } = mocksEngine.generateOutcomeFromScoreString({
    scoreString: '6-1 2-1',
    winningSide: 1,
    matchUpStatus: RETIRED,
  });
  expect(outcome).toBeDefined();
  const before = structuredClone(raw());
  const result = engine.setMatchUpStatus({
    drawId,
    matchUpId: at(east).matchUpId,
    outcome,
    propagateExitStatus: true,
    propagateRetirementAsExit: true,
  });
  expect(result.success).toBe(true);
  return drawInvariants(raw(), before);
}

it('stores a generated retirement score cleanly with default copying', () => {
  expect(scoreRetirement(false)).toEqual([]);
});
witness(
  'a generated retirement score carries empty tiebreak fields after loading without a copy',
  'undefined-key',
  () => {
    return { target: east, violations: scoreRetirement(true), path: '.side1TiebreakScore' };
  },
);

it.each([duo, d3, college] as const)('a directly scored %s dual preserves both arriving teams', (tie) => {
  fresh(PAGE_PLAYOFF, 4, true, tie);
  enter(eliminator, two);
  enter(qualifier, two);
  expect(at(second).sides?.map((s) => s.lineUp?.length)).toEqual([expect.any(Number), expect.any(Number)]);
});

it.each([
  [duo, 2],
  [d3, 5],
  [college, 4],
] as const)('the deciding line advances the %s team', (tie, wins) => {
  fresh(COMPASS, 8, true, tie);
  for (let i = 0; i < wins; i++) expect(put(singles(at(east))[i])).toEqual([]);
  expect(at(east).winningSide).toBe(1);
  expect(at(west).sides?.some((s) => s.lineUp?.length)).toBe(true);
});

function position(participantsCount: number) {
  fresh(ROUND_ROBIN_WITH_PLAYOFF, participantsCount);
  const group = structures().find((s) => s.structureType === CONTAINER);
  if (group?.structureType !== CONTAINER) throw Error('missing groups');
  for (const s of group.structures) {
    if (s.structureType === CONTAINER) continue;
    for (const m of s.matchUps ?? []) {
      if (m.drawPositions?.every((p) => s.positionAssignments?.some((a) => a.drawPosition === p && a.participantId)))
        expect(put(m)).toEqual([]);
    }
  }
  const before = structuredClone(raw());
  const result = engine.automatedPlayoffPositioning({ drawId, structureId: group.structureId, random: () => 0.314159 });
  expect(result.success).toBe(true);
  expect(drawInvariants(raw(), before)).toEqual([]);
  return structures()
    .filter((s) => s.structureName === 'Gold' || s.structureName === 'Silver')
    .flatMap((s) =>
      s.structureType === CONTAINER ? [] : (s.positionAssignments?.filter((a) => a.participantId) ?? []),
    );
}
it('places all eight teams from two complete groups', () => expect(position(8)).toHaveLength(8));
describe.each([6, 7])('playoff placement with BYEs in groups of four, %i teams', (count) => {
  let placed: number;
  beforeAll(() => {
    placed = position(count).length;
  });
  it('places every ranked team', () => expect(placed).toBe(count));
});

it('detects a wrong tally and duplicate positions without changing the stored record', () => {
  fresh(COMPASS, 8);
  for (const match of singles(at(east))) expect(put(match)).toEqual([]);
  const stored = raw();
  const before = structuredClone(stored);
  const damaged = structuredClone(stored);
  const source = damaged.events![0].drawDefinitions![0].structures!.find((s) => s.structureName === 'East');
  if (!source || source.structureType === CONTAINER) throw Error('East');
  const match = source.matchUps!.find((m) => m.matchUpId === at(east).matchUpId)!;
  match.winningSide = 2;
  match.drawPositions = [1, 1, 2];
  const violations = drawInvariants(damaged, before).map((v) => v.rule);
  expect(violations).toContain('capacity');
  expect(violations).toContain('tie-winner');
  expect(raw()).toStrictEqual(before);
});
