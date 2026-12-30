import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { SINGLES } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';
import {
  COMPASS,
  CURTIS_CONSOLATION,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  OLYMPIC,
} from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const drawId = 'changed-winner';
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

const results = () =>
  (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((m) => !m.collectionId);

/** Each result of the draw, and which drawPosition or BYE holds each side. */
const standing = () =>
  results().map(({ structureName, roundNumber, roundPosition, matchUpStatus, winningSide, drawPositions, sides }) => ({
    sides: sides?.map((side) => (side.participantId ? side.drawPosition : !!side.bye)),
    positions: drawPositions?.filter(Boolean) ?? [],
    at: [structureName, roundNumber, roundPosition],
    matchUpStatus,
    winningSide,
  }));

type Step = [roundPosition: number, outcome: MatchUpOutcome];

function play(drawType: string, team: boolean, byes: boolean, steps: Step[], declareWins = false) {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType, drawSize: 8, ...(team && { eventType: TEAM, tieFormat }) }],
    nonRandom: 400104,
    setState: true,
  });

  if (team) expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  for (const [roundPosition, outcome] of steps) {
    const opening = results().filter((m) => m.roundNumber === 1 && m.structureName === results()[0].structureName);
    const request = {
      policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: byes } },
      matchUpId: defined(opening.find((m) => m.roundPosition === roundPosition)).matchUpId,
      outcome: structuredClone(outcome),
      propagateExitStatus: true,
      drawId,
    };
    const result =
      declareWins && !outcome.matchUpStatus
        ? engine.setMatchUpStatus({ ...request, disableAutoCalc: true })
        : playFixtureResult(request);
    expect(result.success, JSON.stringify(result.error)).toBe(true);
  }
  return standing();
}

const replaced: [string, MatchUpOutcome][] = [
  ['a win', { winningSide: 1 }],
  ['a walkover', { matchUpStatus: WALKOVER, winningSide: 1 }],
  ['a double walkover', { matchUpStatus: DOUBLE_WALKOVER }],
];
const entered: [string, MatchUpOutcome][] = [
  ['a win', { winningSide: 2 }],
  ['a default', { matchUpStatus: DEFAULTED, winningSide: 2 }],
];

// The neighbour's walkover carries into the other draw. There it can give a player an award nobody entered.
// A line reversal beside the carry is still refused in the first two
// fixtures. Keep their win-to-win cases on the original declared result.
describe.each([
  [COMPASS, true],
  [OLYMPIC, true],
  [FEED_IN_CHAMPIONSHIP, false],
  [FIRST_MATCH_LOSER_CONSOLATION, false],
  [CURTIS_CONSOLATION, false],
  [DOUBLE_ELIMINATION, false],
] as const)('the other side wins beside a carried walkover in %s', (drawType, heldReversal) => {
  describe.each([
    ['singles', false],
    ['teams', true],
  ])('%s', (_type, team) => {
    it.each(replaced.flatMap(([from, first]) => entered.map(([to, last]) => ({ from, to, first, last }))))(
      '$to replaces $from as if it were the first result',
      ({ first, last }) => {
        const neighbour: Step = [1, { matchUpStatus: WALKOVER, winningSide: 1 }];
        for (const byes of [true, false]) {
          const declareWins = !!team && heldReversal && !first.matchUpStatus && !last.matchUpStatus;
          const fresh = play(drawType, team, byes, [neighbour, [2, last]], declareWins);
          expect(play(drawType, team, byes, [neighbour, [2, first], [2, last]], declareWins)).toStrictEqual(fresh);
        }
      },
    );
  });
});

// A cleared result was never played. What its neighbours sent on stays.
describe.each([COMPASS, OLYMPIC, FEED_IN_CHAMPIONSHIP, FIRST_MATCH_LOSER_CONSOLATION, CURTIS_CONSOLATION])(
  'a result cleared between two exits in %s',
  (drawType) => {
    it.each([
      ['singles', false],
      ['teams', true],
    ])('leaves the draw of %s as the exits made it', (_type, team) => {
      const planned = team && [FIRST_MATCH_LOSER_CONSOLATION, CURTIS_CONSOLATION].includes(drawType);
      const recorder = vi.spyOn(recording, 'recordWholeCall').mockClear();
      const cleared: MatchUpOutcome = { matchUpStatus: TO_BE_PLAYED, winningSide: undefined, score: { sets: [] } };
      const exits: MatchUpOutcome[] = [
        { matchUpStatus: WALKOVER, winningSide: 1 },
        { matchUpStatus: DOUBLE_WALKOVER },
        { matchUpStatus: DOUBLE_DEFAULT },
      ];
      for (const byes of [true, false])
        for (const [index, before] of exits.entries())
          for (const after of [exits[(index + 1) % exits.length]])
            for (const [, result] of replaced) {
              const standing = play(drawType, team, byes, [
                [1, before],
                [3, after],
              ]);
              const steps: Step[] = [
                [1, before],
                [2, result],
                [3, after],
                [2, cleared],
              ];
              expect(play(drawType, team, byes, steps)).toStrictEqual(standing);
              if (planned) expect(recorder).not.toHaveBeenCalled();
            }
    });
  },
);
