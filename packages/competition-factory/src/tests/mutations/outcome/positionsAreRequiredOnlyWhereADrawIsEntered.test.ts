import { matchUpsOf, positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { afterEach, describe, expect, it } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { ABANDONED, CANCELLED, NOT_PLAYED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { MISSING_ASSIGNMENTS } from '@Constants/errorConditionConstants';
import type { MatchUp, Structure } from '@Types/tournamentTypes';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { SCORE } from '@Constants/matchUpActionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import {
  COMPASS,
  CONSOLATION,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  MAIN,
  PLAY_OFF,
  QUALIFYING,
  ROUND_ROBIN,
  ROUND_ROBIN_WITH_PLAYOFF,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';

/**
 * A policy may require every position of a structure to be assigned before a result is entered there. It asks this
 * only where a draw is entered: a qualifying structure, and the first structure of the main draw. A structure that
 * fills as results come in (a consolation, a playoff, any later structure) takes a result as soon as a match has its
 * two players, exactly as it does without the policy.
 */
const drawId = 'positions-required';

afterEach(() => engine.reset());

const policy = (scoring: object) => ({ [POLICY_TYPE_SCORING]: scoring });
const required = policy({ requireAllPositionsAssigned: true });
const notRequired = policy({ requireAllPositionsAssigned: false });

const levels = ['tournament', 'event', 'draw'] as const;
type Level = (typeof levels)[number];

function attach(level: Level, policyDefinitions: object) {
  const { eventId } = defined(engine.getEvent({ drawId }).event);
  const scope = { tournament: {}, event: { eventId }, draw: { drawId } }[level];
  const result = engine.attachPolicies({ ...scope, policyDefinitions });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
}

const scored = (winningSide: number) =>
  mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide }).outcome;

const draw = () => defined(storedRecord().events?.[0].drawDefinitions?.[0]);
const structures = () => defined(draw().structures);
const entered = (structure: Structure) =>
  structure.stage === QUALIFYING || (structure.stage === MAIN && structure.stageSequence === 1);
const parts = (structure: Structure) => structuresOf(structure) ?? [structure];
const unassigned = (structure: Structure) =>
  parts(structure)
    .flatMap((part) => positionAssignmentsOf(part) ?? [])
    .filter((assignment) => !assignment.participantId && !assignment.bye && !assignment.qualifier).length;

/** the matches of a structure whose two players are placed and which have no result */
function waiting(structure: Structure): MatchUp[] {
  return parts(structure)
    .flatMap((part) => {
      const placed = new Set(
        positionAssignmentsOf(part)
          ?.filter((a) => a.participantId)
          .map((a) => a.drawPosition),
      );
      return (matchUpsOf(part) ?? []).filter(
        (m) =>
          !m.winningSide &&
          (!m.matchUpStatus || m.matchUpStatus === TO_BE_PLAYED) &&
          m.drawPositions?.filter((position) => position && placed.has(position)).length === 2,
      );
    })
    .sort(
      (a, b) =>
        (a.roundNumber ?? 0) - (b.roundNumber ?? 0) ||
        (a.roundPosition ?? 0) - (b.roundPosition ?? 0) ||
        a.matchUpId.localeCompare(b.matchUpId),
    );
}

/** what the record holds for one match */
function held(matchUpId: string) {
  const all = structures().flatMap((structure) => parts(structure).flatMap((part) => matchUpsOf(part) ?? []));
  const { matchUpStatus, winningSide, score, drawPositions, matchUpStatusCodes } = defined(
    all.find((m) => m.matchUpId === matchUpId),
  );
  return structuredClone({ matchUpStatus, winningSide, score, drawPositions, matchUpStatusCodes });
}

/** what every match holds, read by place */
const standing = () =>
  (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [])
    .map((m) => ({
      at: [m.structureName, m.roundNumber, m.roundPosition, m.matchUpId].join(' '),
      players: m.sides?.map((side) => side.participantId),
      scored: m.score?.scoreStringSide1 ?? '',
      status: m.matchUpStatus,
      winner: m.winningSide,
    }))
    .sort((a, b) => a.at.localeCompare(b.at));

function refused(matchUpId: string, outcome: MatchUpOutcome) {
  const before = structuredClone(storedRecord());
  expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome }).error).toEqual(MISSING_ASSIGNMENTS);
  expect(storedRecord()).toStrictEqual(before);
}

const offersScore = (matchUpId: string) =>
  !!engine.matchUpActions({ drawId, matchUpId }).validActions?.some((action) => action.type === SCORE);
const readyToScore = (matchUpId: string) =>
  engine.allDrawMatchUps({ drawId, inContext: true }).matchUps?.find((m) => m.matchUpId === matchUpId)?.readyToScore;

const playoffGroups = [
  { finishingPositions: [1, 2], structureName: 'Gold' },
  { finishingPositions: [3, 4], structureName: 'Silver' },
];

/** the groups are finished and the first playoff has only two of its four places filled */
function fillHalfThePlayoff() {
  const playoffs = structures().filter((structure) => !entered(structure));
  if (playoffs.some((playoff) => positionAssignmentsOf(playoff)?.some((assignment) => assignment.participantId)))
    return false;
  const placed = engine.automatedPlayoffPositioning({
    structureId: defined(structures().find(entered)).structureId,
    random: () => 0.3,
    drawId,
  });
  expect(placed.success, JSON.stringify(placed.error)).toBe(true);
  const { structureId } = playoffs[0];
  for (const drawPosition of [3, 4]) {
    const removed = engine.removeDrawPositionAssignment({ drawId, structureId, drawPosition });
    expect(removed.success, JSON.stringify(removed.error)).toBe(true);
  }
  expect(unassigned(playoffs[0])).toBe(2);
  return true;
}

type Fed = { name: string; drawType: string; drawSize: number; fills: number; stages: string[]; groups?: boolean };

const fedDraws: Fed[] = [
  { name: 'a consolation of first round losers', drawType: FIRST_ROUND_LOSER_CONSOLATION, drawSize: 8, fills: 1, stages: [CONSOLATION] }, // prettier-ignore
  { name: 'a consolation of first match losers', drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 8, fills: 1, stages: [CONSOLATION] }, // prettier-ignore
  {
    name: 'the structures of a compass draw fed from east',
    drawType: COMPASS,
    drawSize: 16,
    fills: 3,
    stages: [PLAY_OFF],
  },
  { name: 'a feed-in consolation', drawType: FEED_IN_CHAMPIONSHIP, drawSize: 8, fills: 1, stages: [CONSOLATION] },
  { name: 'the fed structures of a double elimination', drawType: DOUBLE_ELIMINATION, drawSize: 8, fills: 1, stages: [CONSOLATION] }, // prettier-ignore
  { name: 'a playoff after round robin groups', drawType: ROUND_ROBIN_WITH_PLAYOFF, drawSize: 8, fills: 1, stages: [PLAY_OFF], groups: true }, // prettier-ignore
];

/**
 * Play a whole draw whose first structure is fully positioned. A later structure is preferred whenever it has a match
 * to play, so its results are entered while it is still being filled.
 */
function play({ drawType, drawSize, groups }: Fed, level?: Level, policyDefinitions: object = required) {
  const generated = mocks.generateTournamentRecord({
    drawProfiles: [
      { drawId, drawType, drawSize, ...(groups && { structureOptions: { groupSize: 4, playoffGroups } }) },
    ],
    nonRandom: 1,
    setState: true,
  });
  expect(generated.success).toBe(true);
  if (level) attach(level, policyDefinitions);

  const steps: object[] = [];
  const filling = new Set<string>();
  const stages = new Set<string>();
  for (let step = 0; step < 100; step++) {
    const later = structures().filter((structure) => !entered(structure));
    const first = structures().filter(entered);
    let structure = [...later, ...first].find((candidate) => waiting(candidate).length);
    if (!structure && groups && fillHalfThePlayoff()) structure = later.find((s) => waiting(s).length);
    if (!structure) break;
    const { matchUpId } = waiting(structure)[0];
    const empty = unassigned(structure);
    if (!entered(structure) && empty) {
      filling.add(structure.structureId);
      stages.add([structure.stage, structure.stageSequence].join(' '));
    }
    const offered = { score: offersScore(matchUpId), ready: readyToScore(matchUpId) };
    const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome: scored(1 + (step % 2)) });
    steps.push({
      in: [structure.stage, structure.stageSequence, structure.structureName].join(' '),
      error: result.error,
      empty,
      offered,
      held: held(matchUpId),
      standing: standing(),
    });
  }
  return { steps, filling: filling.size, stages: [...stages] };
}

describe.each(levels)('a policy on the %s requires all positions', (level) => {
  describe('where a draw is entered, a result waits for every position', () => {
    function open(drawProfile: object) {
      const generated = mocks.generateTournamentRecord({
        drawProfiles: [{ drawSize: 8, drawId, automated: false, ...drawProfile }],
        nonRandom: 1,
        setState: true,
      });
      expect(generated.success).toBe(true);
    }

    /** two players are placed opposite each other in an otherwise empty structure */
    function placeTwo(stage: string) {
      const structure = defined(structures().find((s) => s.stage === stage && s.stageSequence === 1));
      const { structureId } = structure;
      const entries = defined(engine.getEvent({ drawId }).event?.entries).filter(
        (entry) => (entry.entryStage ?? MAIN) === stage,
      );
      const first = defined(matchUpsOf(parts(structure)[0])?.find((m) => m.roundNumber === 1));
      defined(first.drawPositions).forEach((drawPosition, i) => {
        const { participantId } = entries[i];
        const result = engine.assignDrawPosition({ participantId, drawPosition, structureId, drawId });
        expect(result.success, JSON.stringify(result.error)).toBe(true);
      });
      expect(unassigned(structure)).toBeGreaterThan(0);
      expect(waiting(structure).map((m) => m.matchUpId)).toContain(first.matchUpId);
      return first.matchUpId;
    }

    const qualifyingProfiles = [{ structureProfiles: [{ qualifyingPositions: 2, drawSize: 8 }] }];
    const places: [string, object, string][] = [
      ['a qualifying structure', { drawType: SINGLE_ELIMINATION, qualifyingProfiles }, QUALIFYING],
      ['the first structure of an elimination draw', { drawType: SINGLE_ELIMINATION }, MAIN],
      ['the first structure of a draw with a consolation', { drawType: FIRST_MATCH_LOSER_CONSOLATION }, MAIN],
      ['the groups of a round robin', { drawType: ROUND_ROBIN }, MAIN],
      ['a main draw fed from qualifying', { drawType: SINGLE_ELIMINATION, qualifyingProfiles }, MAIN],
    ];

    describe.each(places)('%s', (_name, drawProfile, stage) => {
      it('refuses a winner, a score and an exit', () => {
        open(drawProfile);
        const matchUpId = placeTwo(stage);
        attach(level, required);
        expect(offersScore(matchUpId)).toBe(false);
        expect(readyToScore(matchUpId)).toBe(false);
        refused(matchUpId, scored(1));
        refused(matchUpId, { winningSide: 2 });
        refused(matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 });
      });

      it.each([
        ['with no policy', undefined],
        ['with a policy that does not require them', notRequired],
      ])('takes the result %s', (_policy, policyDefinitions) => {
        open(drawProfile);
        const matchUpId = placeTwo(stage);
        if (policyDefinitions) attach(level, policyDefinitions);
        expect(offersScore(matchUpId)).toBe(true);
        expect(readyToScore(matchUpId)).toBe(true);
        const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome: scored(1) });
        expect(result.success, JSON.stringify(result.error)).toBe(true);
        expect(held(matchUpId)).toMatchObject({ winningSide: 1 });
      });

      it.each([ABANDONED, CANCELLED, NOT_PLAYED] as const)('still lets the match be called off as %s', (status) => {
        open(drawProfile);
        const matchUpId = placeTwo(stage);
        attach(level, required);
        const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome: { matchUpStatus: status } });
        expect(result.success, JSON.stringify(result.error)).toBe(true);
        expect(held(matchUpId).matchUpStatus).toBe(status);
      });

      it('still lets a result entered earlier be cleared', () => {
        open(drawProfile);
        const matchUpId = placeTwo(stage);
        const before = standing();
        expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome: scored(1) }).success).toBe(true);
        attach(level, required);
        refused(matchUpId, scored(2));
        const cleared = engine.setMatchUpStatus({ drawId, matchUpId, outcome: { matchUpStatus: TO_BE_PLAYED } });
        expect(cleared.success, JSON.stringify(cleared.error)).toBe(true);
        expect(standing()).toStrictEqual(before);
      });
    });

    it('judges a main draw fed from qualifying as the first structure of the main draw', () => {
      open({ drawType: SINGLE_ELIMINATION, qualifyingProfiles });
      const fedMain = defined(structures().find((s) => s.stage === MAIN));
      expect(fedMain.stageSequence).toBe(1);
      expect(draw().links?.some((link) => link.target.structureId === fedMain.structureId)).toBe(true);
    });
  });

  describe.each(fedDraws)('in $name', (fed) => {
    it('a result is taken while positions are still empty, as it is without the policy', () => {
      const under = play(fed, level);
      const without = play(fed);

      expect(under.steps.length).toBeGreaterThan(0);
      expect(under.steps).toStrictEqual(without.steps);
      for (const step of under.steps) expect(step).toMatchObject({ error: undefined, offered: { score: true } });
      // results were entered in this many later structures while they still had empty positions
      expect(under.filling).toBeGreaterThanOrEqual(fed.fills);
      for (const stage of under.stages) expect(stage).not.toBe([MAIN, 1].join(' '));
      for (const stage of fed.stages) expect(under.stages.some((found) => found.startsWith(stage))).toBe(true);
    });

    it('a policy that does not require them changes nothing either', () => {
      expect(play(fed, level, notRequired).steps).toStrictEqual(play(fed).steps);
    });
  });

  it('a requirement named for a later structure is not applied to it', () => {
    const named = policy({
      stage: {
        [CONSOLATION]: {
          requireAllPositionsAssigned: true,
          stageSequence: { 1: { requireAllPositionsAssigned: true } },
        },
        [PLAY_OFF]: { requireAllPositionsAssigned: true },
        [MAIN]: { stageSequence: { 2: { requireAllPositionsAssigned: true } } },
      },
    });
    for (const fed of fedDraws) expect(play(fed, level, named).steps).toStrictEqual(play(fed).steps);
  });
});
