import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { attachTeamLineUps, playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { expect, it } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { FEED_IN_CHAMPIONSHIP, FIRST_ROUND_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { COMPLETED, DEFAULTED, RETIRED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { SINGLES, TEAM } from '@Constants/eventConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const drawId = 'entered-exit';
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};
const at = (structureName: string, roundPosition: number) =>
  defined(
    (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).find(
      (m) =>
        !m.collectionId &&
        m.structureName === structureName &&
        m.roundNumber === 1 &&
        m.roundPosition === roundPosition,
    ),
  );
const enter = (structureName: string, roundPosition: number, outcome: MatchUpOutcome) =>
  playFixtureResult({ drawId, matchUpId: at(structureName, roundPosition).matchUpId, outcome });
const shown = () => {
  const { matchUpStatus, winningSide, sides } = at('Consolation', 2);
  return { matchUpStatus, winningSide, held: sides?.map((side) => side.participantId) };
};

const cases = [SINGLES, TEAM].flatMap((eventType) =>
  [FEED_IN_CHAMPIONSHIP, FIRST_ROUND_LOSER_CONSOLATION].flatMap((drawType) =>
    ([WALKOVER, DEFAULTED] as const).flatMap((status) =>
      ([COMPLETED, RETIRED] as const).map((first) => ({ eventType, drawType, status, first })),
    ),
  ),
);

/**
 * The first loser waits in the consolation and is out by an exit entered there. The second arrives and wins by it. That
 * is a result somebody entered: the match the first loser came from keeps its winner until the exit is cleared.
 */
it.each(cases)(
  '$eventType $drawType: a $status entered there holds both, source $first',
  ({ eventType, drawType, status, first }) => {
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawSize: 8, drawType, drawId, eventType, ...(eventType === TEAM ? { tieFormat } : {}) } as any],
      nonRandom: 1,
      setState: true,
    });
    if (eventType === TEAM) attachTeamLineUps(drawId);
    engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
    expect(enter('Main', 4, { winningSide: 2, matchUpStatus: first }).success).toBe(true);
    expect(enter('Consolation', 2, { winningSide: 1, matchUpStatus: status }).success).toBe(true);
    expect(enter('Main', 3, { winningSide: 1 }).success).toBe(true);
    const entered = shown();
    expect(entered).toMatchObject({ matchUpStatus: status, winningSide: 1 });

    expect(enter('Main', 4, { winningSide: 1, matchUpStatus: COMPLETED }).error).toBeDefined();
    expect(shown()).toEqual(entered);

    expect(enter('Consolation', 2, { matchUpStatus: TO_BE_PLAYED, score: { sets: [] } }).success).toBe(true);
    expect(enter('Main', 4, { winningSide: 1, matchUpStatus: COMPLETED }).success).toBe(true);
    expect(shown().winningSide).toBeUndefined();
    expect(shown().held).not.toEqual(entered.held);
  },
);
