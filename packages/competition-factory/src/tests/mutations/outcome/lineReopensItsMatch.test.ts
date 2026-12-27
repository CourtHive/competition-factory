import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { afterEach, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { IN_PROGRESS, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'line-reopens-its-match';
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};
const duals = () => (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((m) => m.tieMatchUps);
const enter = (matchUpId: string, outcome: MatchUpOutcome) =>
  expect(engine.setMatchUpStatus({ propagateExitStatus: true, matchUpId, outcome, drawId }).success).toBe(true);
const standing = () =>
  duals().map((m) => [
    `${m.structureName} ${m.roundNumber}/${m.roundPosition}`,
    m.matchUpStatus,
    m.winningSide,
    m.score?.scoreStringSide1,
    m.sideExitProvenance,
    m.sides?.map((side) => [side.participantId, !!side.bye, side.lineUp?.length]),
    m.tieMatchUps?.map((line) => [line.matchUpStatus, line.winningSide]),
  ]);

afterEach(() => vi.restoreAllMocks());

/** nine teams in a draw of 16: the second round's loser had a BYE before it, and meets another in the consolation */
const generate = () => {
  mocks.generateTournamentRecord({
    drawProfiles: [
      {
        participantsCount: 9,
        drawSize: 16,
        drawType: FIRST_MATCH_LOSER_CONSOLATION,
        drawId,
        tieFormat,
        eventType: TEAM,
      },
    ] as any,
    nonRandom: 1,
    setState: true,
  });
  generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true } as any);
};
/** a second round match between two teams that had a BYE */
const open = () =>
  defined(
    duals().find((m) => m.structureName === 'Main' && m.roundNumber === 2 && m.sides?.every((x) => x.participantId)),
  );

it.each<[string, MatchUpOutcome]>([
  ['taken back', { matchUpStatus: TO_BE_PLAYED, score: { sets: [] } }],
  ['won by the other side', { winningSide: 2 }],
])('a line %s: the match is open again, with the points of its lines, and what it sent on is gone', (_name, change) => {
  const line = (index: number) => defined(open().tieMatchUps?.[index]).matchUpId;
  generate();
  enter(line(0), { winningSide: 1 });
  if (change.winningSide) enter(line(1), change);
  const fresh = standing();

  generate();
  enter(line(0), { winningSide: 1 });
  enter(line(1), { winningSide: 1 });
  expect(open().winningSide).toBe(1);
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  enter(line(1), change);
  expect(recorded).not.toHaveBeenCalled();
  expect(open()).toMatchObject({ matchUpStatus: IN_PROGRESS });
  expect(open().winningSide).toBeUndefined();
  expect(standing()).toEqual(fresh);
});
