import { attachTeamLineUps, playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { COMPLETED, DOUBLE_WALKOVER, IN_PROGRESS, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS, OLYMPIC, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { SINGLES } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const drawId = 'carried-team-exits';
const walkover: MatchUpOutcome = { matchUpStatus: WALKOVER, winningSide: 1 };

afterEach(() => vi.restoreAllMocks());

function prepare(drawType: string) {
  const tieFormat = {
    winCriteria: { valueGoal: 2 },
    collectionDefinitions: [
      {
        matchUpFormat: 'SET3-S:6/TB7',
        collectionName: 'Singles',
        collectionId: 'singles',
        matchUpType: SINGLES,
        matchUpCount: 3,
        matchUpValue: 1,
      },
    ],
  };
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType, drawSize: 8, eventType: TEAM, tieFormat }],
    nonRandom: 400105,
    setState: true,
  });
  attachTeamLineUps(drawId);
}

const at = (structureName: string, roundNumber: number, roundPosition: number) =>
  defined(
    (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).find(
      (m) =>
        m.tieMatchUps &&
        m.structureName === structureName &&
        m.roundNumber === roundNumber &&
        m.roundPosition === roundPosition,
    ),
  );

function enter(matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus?: boolean) {
  const carries = propagateExitStatus === undefined ? {} : { propagateExitStatus };
  const result = playFixtureResult({ drawId, matchUpId, outcome: structuredClone(outcome), ...carries });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
}

describe.each([COMPASS, OLYMPIC])('team exits carried to the West in %s', (drawType) => {
  it('keeps both carried exits when a line is played', () => {
    prepare(drawType);
    enter(at('East', 1, 1).matchUpId, walkover, true);
    enter(at('East', 1, 2).matchUpId, walkover, true);
    const met = at('West', 1, 1);
    expect(met.matchUpStatus).toBe(DOUBLE_WALKOVER);
    expect(at('West', 2, 1).matchUpStatus).toBe(WALKOVER);

    const recorder = vi.spyOn(recording, 'recordWholeCall');
    enter(defined(met.tieMatchUps)[0].matchUpId, { winningSide: 2 });
    expect(recorder).not.toHaveBeenCalled();
    expect(at('West', 1, 1).matchUpStatus).toBe(DOUBLE_WALKOVER);
    expect(at('West', 2, 1).matchUpStatus).toBe(WALKOVER);
    const played = at('West', 1, 1);
    expect(played.tieMatchUps?.[0].winningSide).toBe(2);
    expect(played.score).toBeUndefined();
    expect(played.sideExitProvenance).toEqual(met.sideExitProvenance);
    expect(at('West', 2, 1).sideExitProvenance).toBeDefined();
    for (const position of [1, 2]) expect(at('East', 1, position).matchUpStatus).toBe(WALKOVER);
  });

  it('takes one back when the same walkover is entered again without carrying it', () => {
    prepare(drawType);
    const source = at('East', 1, 1).matchUpId;
    enter(source, walkover, true);
    enter(at('East', 1, 2).matchUpId, { winningSide: 1 });
    const loser = at('West', 1, 1);
    expect(loser.matchUpStatus).toBe(WALKOVER);
    expect(loser.winningSide).toBe(2);

    enter(source, walkover, false);
    const open = at('West', 1, 1);
    expect(open.matchUpStatus).toBe(TO_BE_PLAYED);
    expect(open.winningSide).toBeUndefined();
    expect(open.sides?.map((side) => side.participantId)).toEqual(loser.sides?.map((side) => side.participantId));

    enter(source, walkover, true);
    expect(at('West', 1, 1).winningSide).toBe(2);
    // without a word about carrying, it stays as it was decided
    enter(source, walkover);
    expect(at('West', 1, 1).winningSide).toBe(2);
  });
});

// The produced award stands while a line is played. Clearing the original double walkover takes the award back.
describe.each([
  [COMPASS, 'East'],
  [SINGLE_ELIMINATION, 'Main'],
])('in %s', (drawType, main) => {
  it.each<[string, number[], string, number | undefined]>([
    ['leaves the dual open', [], IN_PROGRESS, undefined],
    ['decides the dual', [0], COMPLETED, 2],
  ])(
    'clearing a double walkover after a line %s, and the other lines keep their scores',
    (_name, before, status, winner) => {
      prepare(drawType);
      const dual = at(main, 1, 2);
      const lines = defined(dual.tieMatchUps).map((line) => line.matchUpId);
      const score = { scoreStringSide1: '1-6 1-6', scoreStringSide2: '6-1 6-1' };
      const sets = [1, 2].map((setNumber) => ({ setNumber, side1Score: 1, side2Score: 6, winningSide: 2 }));
      const played: MatchUpOutcome = { matchUpStatus: COMPLETED, score: { ...score, sets }, winningSide: 2 };
      for (const line of before) enter(lines[line], played);
      enter(dual.matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
      enter(at(main, 1, 1).matchUpId, { winningSide: 1 });
      expect(at(main, 2, 1).winningSide).toBe(1);

      const recorder = vi.spyOn(recording, 'recordWholeCall');
      enter(lines[1], played);
      expect(at(main, 1, 2).matchUpStatus).toBe(DOUBLE_WALKOVER);
      expect(at(main, 2, 1).winningSide).toBe(1);
      enter(dual.matchUpId, { matchUpStatus: TO_BE_PLAYED });
      expect(recorder).not.toHaveBeenCalled();
      const after = at(main, 1, 2);
      expect(after.matchUpStatus).toBe(status);
      expect(after.winningSide).toBe(winner);
      for (const line of [...before, 1]) {
        expect(after.tieMatchUps?.[line].winningSide).toBe(2);
        expect(after.tieMatchUps?.[line].score?.scoreStringSide1).toBe('1-6 1-6');
      }
      const next = at(main, 2, 1);
      expect(next.matchUpStatus).toBe(TO_BE_PLAYED);
      expect(next.winningSide).toBeUndefined();
      expect(next.sides?.filter((side) => side.participantId)).toHaveLength(winner ? 2 : 1);
    },
  );
});
