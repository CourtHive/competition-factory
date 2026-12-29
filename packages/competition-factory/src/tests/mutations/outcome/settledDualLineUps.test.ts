import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { afterEach, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { BYE, COMPLETED, DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import { SINGLES } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'settled-dual-line-ups';

afterEach(() => vi.restoreAllMocks());

const duals = () => (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((m) => m.tieMatchUps);
const dualById = (id?: string) => defined(duals().find(({ matchUpId }) => matchUpId === id));
const holds = ({ sides }: HydratedMatchUp, participantId: string) =>
  !!sides?.some((side) => side.participantId === participantId);
const playersOf = (matchUpId?: string, participantId?: string) =>
  dualById(matchUpId)
    .sides?.find((side) => side.participantId === participantId)
    ?.lineUp?.map((player) => player.participantId);

function enter(matchUpId: string, outcome: MatchUpOutcome) {
  const result = engine.setMatchUpStatus({ propagateExitStatus: true, matchUpId, outcome, drawId });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
}

const opening = (position: number) =>
  defined(duals().find(({ roundNumber, roundPosition }) => roundNumber === 1 && roundPosition === position));

// The first position has a BYE, so the winner meets a team already waiting in the next dual.
it.each([WALKOVER, DEFAULTED] as const)(
  'both teams of a %s take their line-ups on once clearing the exit lets the lines decide it',
  (exit) => {
    mocks.generateTournamentRecord({
      drawProfiles: [
        {
          tieFormat: {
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
          },
          drawType: DOUBLE_ELIMINATION,
          participantsCount: 7,
          eventType: TEAM,
          drawSize: 8,
          drawId,
        },
      ],
      nonRandom: 41,
      setState: true,
    });
    engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
    expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
    const { matchUpId, winnerMatchUpId, sides, tieMatchUps } = opening(2);
    const [winner, loser] = defined(sides).map(({ participantId }) => defined(participantId));
    const [first, second, third] = defined(tieMatchUps);
    enter(second.matchUpId, { winningSide: 2 });
    enter(third.matchUpId, { winningSide: 1 });
    enter(matchUpId, { matchUpStatus: exit, winningSide: 1 });
    const chosen = playersOf(matchUpId, winner);
    expect(chosen?.length).toBeGreaterThan(0);

    const recorder = vi.spyOn(recording, 'recordWholeCall');
    enter(first.matchUpId, { winningSide: 1 });
    expect(dualById(matchUpId).matchUpStatus).toBe(exit);
    enter(matchUpId, { matchUpStatus: TO_BE_PLAYED });
    expect(recorder).not.toHaveBeenCalled();
    expect(dualById(matchUpId)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
    expect(playersOf(winnerMatchUpId, winner)).toEqual(chosen);
    // the losing team passes a BYE in the backdraw: it has its players in the dual with the BYE and in the one beyond
    const reached = duals().filter((dual) => dual.matchUpId !== matchUpId && holds(dual, loser));
    expect(reached.map(({ roundNumber, matchUpStatus }) => [roundNumber, matchUpStatus]).sort()).toEqual([
      [1, BYE],
      [2, TO_BE_PLAYED],
    ]);
    for (const dual of reached) expect(playersOf(dual.matchUpId, loser)).toEqual(playersOf(matchUpId, loser));
  },
);
