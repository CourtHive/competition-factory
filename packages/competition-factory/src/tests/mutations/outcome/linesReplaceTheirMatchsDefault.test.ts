import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { afterEach, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { COMPLETED, DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS, FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_PROGRESSION, POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'lines-replace-a-default';
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};
const duals = () => (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((m) => m.tieMatchUps);
const home = (roundNumber: number, roundPosition: number) =>
  defined(
    duals().find(
      (m) =>
        ['Main', 'East'].includes(m.structureName ?? '') &&
        m.roundNumber === roundNumber &&
        m.roundPosition === roundPosition,
    ),
  );

afterEach(() => vi.restoreAllMocks());

const changes: [string, MatchUpOutcome][] = [
  ['won by the other side', { winningSide: 1 }],
  ['taken back', { matchUpStatus: TO_BE_PLAYED, score: { sets: [] } }],
];
const cases = [COMPASS, FIRST_MATCH_LOSER_CONSOLATION].flatMap((drawType) =>
  [true, false].flatMap((doubleExitPropagateBye) =>
    ([WALKOVER, DEFAULTED] as const).flatMap((status) =>
      [true, false].flatMap((playedOn) =>
        changes.map(([name, change]) => ({ drawType, doubleExitPropagateBye, status, playedOn, name, change })),
      ),
    ),
  ),
);

/** A team out by a walkover is not out once the lines of that match count: it plays its consolation match. */
it.each(cases)(
  '$drawType: a $status over three lines, one then $name (winner played on: $playedOn, byes: $doubleExitPropagateBye)',
  ({ drawType, doubleExitPropagateBye, status, playedOn, change }) => {
    const policyDefinitions = {
      [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false },
      [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye },
    };
    const enter = (matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus?: boolean) =>
      expect(playFixtureResult({ propagateExitStatus, policyDefinitions, matchUpId, outcome, drawId }).success).toBe(
        true,
      );
    const line = (index: number) => defined(home(1, 2).tieMatchUps?.[index]).matchUpId;
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawSize: 8, drawType, drawId, tieFormat, eventType: TEAM } as any],
      nonRandom: 1,
      setState: true,
    });
    generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true } as any);

    enter(home(1, 1).matchUpId, { winningSide: 1 });
    for (const index of [0, 1, 2]) enter(line(index), { winningSide: 2 });
    if (playedOn) enter(defined(home(2, 1).tieMatchUps?.[0]).matchUpId, { winningSide: 2 });
    enter(home(1, 2).matchUpId, { matchUpStatus: status, winningSide: 2 }, true);
    const consolation = () => defined(duals().find((m) => m.matchUpId === home(1, 2).loserMatchUpId));
    expect(consolation()).toMatchObject({ matchUpStatus: status, winningSide: 1 });
    const next = home(2, 1);

    const recorded = vi.spyOn(recording, 'recordWholeCall');
    enter(line(1), change);
    expect(home(1, 2).matchUpStatus).toBe(status);
    expect(consolation()).toMatchObject({ matchUpStatus: status, winningSide: 1 });
    enter(home(1, 2).matchUpId, { matchUpStatus: TO_BE_PLAYED });
    expect(recorded).not.toHaveBeenCalled();
    expect(home(1, 2)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2 });
    expect(consolation().matchUpStatus).toBe(TO_BE_PLAYED);
    expect(consolation().winningSide).toBeUndefined();
    expect(consolation().sideExitProvenance).toBeUndefined();
    expect(consolation().sides?.every((side) => side.participantId)).toBe(true);
    // the winner's next match and its lines are untouched
    const after = home(2, 1);
    expect(after.drawPositions).toEqual(next.drawPositions);
    expect(after.tieMatchUps?.map((m) => m.winningSide)).toEqual(next.tieMatchUps?.map((m) => m.winningSide));
  },
);
