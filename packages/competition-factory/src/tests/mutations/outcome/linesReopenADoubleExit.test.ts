import { attachTeamLineUps, playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { FORMAT_STANDARD } from '@Fixtures/scoring/matchUpFormats';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import { expect, it, vi } from 'vitest';
import engine from '@Engines/syncEngine';

// constants and types
import {
  COMPLETED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  IN_PROGRESS,
  TO_BE_PLAYED,
} from '@Constants/matchUpStatusConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';
import {
  COMPASS,
  CURTIS_CONSOLATION,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
} from '@Constants/drawDefinitionConstants';

/**
 * Clearing the double exit lets the lines count again. What the double exit sent on is taken
 * back, and the draw stands as one in which the double exit was never entered.
 */
const drawId = 'reopened';
const tieFormat = {
  collectionDefinitions: [
    {
      collectionId: 'singles',
      collectionName: 'Singles',
      matchUpType: 'SINGLES',
      matchUpCount: 3,
      matchUpValue: 1,
      matchUpFormat: FORMAT_STANDARD,
    },
  ],
  winCriteria: { valueGoal: 2 },
};
const { outcome: won } = mocks.generateOutcomeFromScoreString({
  matchUpFormat: FORMAT_STANDARD,
  scoreString: '6-1 6-1',
  winningSide: 1,
});
const all = () => engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const main = (roundPosition: number) =>
  defined(
    all().find((m) => m.tieMatchUps && m.stage === 'MAIN' && m.roundNumber === 1 && m.roundPosition === roundPosition),
  );
const standing = () =>
  all().map((m) => [
    m.matchUpId,
    m.matchUpStatus,
    m.winningSide,
    m.score?.scoreStringSide1,
    m.sides?.map((side) => [side.participantId, !!side.bye]),
    Object.keys(m.sideExitProvenance ?? {}),
  ]);

type Entry = { line?: number; outcome: MatchUpOutcome };

function draw(drawType: string, entries: Entry[], matches: number[]) {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawType, drawId, eventType: TEAM, tieFormat } as any],
    nonRandom: 1,
    setState: true,
  });
  attachTeamLineUps(drawId);
  for (const position of matches)
    expect(
      playFixtureResult({ drawId, matchUpId: main(position).matchUpId, outcome: { winningSide: 1 } }).success,
    ).toBe(true);
  for (const { line, outcome } of entries) {
    const target = main(1);
    const matchUpId = line ? defined(target.tieMatchUps)[line - 1].matchUpId : target.matchUpId;
    expect(engine.setMatchUpStatus({ propagateExitStatus: true, matchUpId, outcome, drawId }).error).toBeUndefined();
  }
  const exit = entries.find((entry) => !entry.line);
  if (exit) {
    expect(main(1).matchUpStatus).toBe(exit.outcome.matchUpStatus);
    expect(
      engine.setMatchUpStatus({ drawId, matchUpId: main(1).matchUpId, outcome: { matchUpStatus: TO_BE_PLAYED } })
        .success,
    ).toBe(true);
  }
  return standing();
}

const DRAW_TYPES = [
  COMPASS,
  CURTIS_CONSOLATION,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
];
const cases = DRAW_TYPES.flatMap((drawType) =>
  ([DOUBLE_WALKOVER, DOUBLE_DEFAULT] as const).flatMap((left) =>
    [[], [2], [2, 3, 4]].map((matches) => ({ drawType, left, matches })),
  ),
);

it.each(cases)('$drawType: a line counts after clearing $left, others decided: $matches', (each) => {
  const { drawType, left, matches } = each;
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  const line = { line: 1, outcome: won };
  const reopened = draw(drawType, [{ outcome: { matchUpStatus: left } }, line], matches);
  expect(main(1).matchUpStatus).toBe(IN_PROGRESS);
  expect(recorded).not.toHaveBeenCalled();
  recorded.mockRestore();
  expect(reopened).toEqual(draw(drawType, [line], matches));
});

it.each(cases)('$drawType: a last line both players leave lets the others decide, after a $left: $matches', (each) => {
  const { drawType, left, matches } = each;
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  const lines = [1, 2].map((line) => ({ line, outcome: won }));
  const last: Entry = { line: 3, outcome: { matchUpStatus: DOUBLE_WALKOVER } };
  const reopened = draw(drawType, [...lines, { outcome: { matchUpStatus: left } }, last], matches);
  expect(main(1)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
  expect(recorded).not.toHaveBeenCalled();
  recorded.mockRestore();
  expect(reopened).toEqual(draw(drawType, [...lines, last], matches));
});
