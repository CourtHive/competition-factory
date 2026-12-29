import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { DEFAULTED, DOUBLE_WALKOVER, WALKOVER, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { DrawTypeUnion } from '@Types/tournamentTypes';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';
import {
  COMPASS,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
} from '@Constants/drawDefinitionConstants';

const drawId = 'lines-replace-an-exit';
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};
const duals = () => (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((m) => m.tieMatchUps);
const opening = (roundPosition: number) =>
  defined(
    duals().find(
      (m) =>
        ['Main', 'East'].includes(m.structureName ?? '') && m.roundNumber === 1 && m.roundPosition === roundPosition,
    ),
  );
const enter = (matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus?: boolean) =>
  expect(engine.setMatchUpStatus({ matchUpId, outcome, drawId, propagateExitStatus }).success).toBe(true);

type Entry = [roundPosition: number, outcome: MatchUpOutcome];

/** exits entered on whole matches, then the first of them played by its lines */
function play(drawType: DrawTypeUnion, exits: Entry[], lines: number[]) {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawType, drawId, tieFormat, eventType: TEAM } as any],
    nonRandom: 1,
    setState: true,
  });
  engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
  generateAndAttachLineUps(engine, { useDefaultEventRanking: true, drawId } as any);
  for (const [roundPosition, outcome] of exits) enter(opening(roundPosition).matchUpId, outcome, true);
  for (const [index, winningSide] of lines.entries())
    enter(defined(opening(1).tieMatchUps?.[index]).matchUpId, { winningSide });
  const exit = exits.find(([position]) => position === 1);
  if (exit) {
    expect(opening(1).matchUpStatus).toBe(exit[1].matchUpStatus);
    enter(opening(1).matchUpId, { matchUpStatus: TO_BE_PLAYED });
  }
  return duals().map((m) => [
    `${m.structureName} ${m.roundNumber}/${m.roundPosition}`,
    m.matchUpStatus,
    m.winningSide,
    m.sideExitProvenance,
    m.sides?.map((side) => [side.participantId, side.bye]),
  ]);
}

describe.each([FEED_IN_CHAMPIONSHIP, MODIFIED_FEED_IN_CHAMPIONSHIP, FIRST_MATCH_LOSER_CONSOLATION, COMPASS] as const)(
  '%s',
  (drawType) => {
    describe.each([
      ['nothing', []],
      ['a carried walkover', [[2, { matchUpStatus: WALKOVER, winningSide: 1 }]]],
      ['a double walkover', [[2, { matchUpStatus: DOUBLE_WALKOVER }]]],
    ] as [string, Entry[]][])('beside %s', (_beside, others) => {
      it.each([
        ['a walkover', { matchUpStatus: WALKOVER, winningSide: 1 }],
        ['a default', { matchUpStatus: DEFAULTED, winningSide: 1 }],
        ['a double walkover', { matchUpStatus: DOUBLE_WALKOVER }],
      ] as [string, MatchUpOutcome][])('clearing %s counts the lines, as in a new draw', (_name, exit) => {
        for (const lines of [
          [1, 1],
          [2, 2],
          [2, 1, 2],
        ]) {
          const fresh = play(drawType, others, lines);
          const recorded = vi.spyOn(recording, 'recordWholeCall');
          const replaced = play(drawType, [...others, [1, exit]], lines);
          expect(replaced, lines.join()).toEqual(fresh);
          expect(recorded, lines.join()).not.toHaveBeenCalled();
          recorded.mockRestore();
        }
      });
    });
  },
);
