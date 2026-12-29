import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { ADAPTIVE, COMPASS, OLYMPIC, PLAYOFF } from '@Constants/drawDefinitionConstants';
import { DEFAULTED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'team-carried-through-structures';
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};
const duals = () => (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((m) => m.tieMatchUps);

// the loser goes to a second structure, loses there by the exit it brought, and goes on to a third
describe.each([ADAPTIVE, COMPASS, OLYMPIC, PLAYOFF])('%s', (drawType) => {
  it.each([WALKOVER, DEFAULTED] as const)('a team carries its %s and its line-up all the way', (matchUpStatus) => {
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawSize: 8, drawType, drawId, tieFormat, eventType: TEAM } as any],
      nonRandom: 1,
      setState: true,
    });
    generateAndAttachLineUps(engine, { useDefaultEventRanking: true, drawId } as any);
    const mainId = duals()[0].structureId;
    const match = (roundPosition: number) =>
      defined(
        duals().find((m) => m.structureId === mainId && m.roundNumber === 1 && m.roundPosition === roundPosition),
      );
    const enter = (roundPosition: number, outcome: MatchUpOutcome, propagateExitStatus: boolean) =>
      expect(
        playFixtureResult({ matchUpId: match(roundPosition).matchUpId, propagateExitStatus, outcome, drawId }).success,
      ).toBe(true);

    enter(2, { winningSide: 1 }, false);
    const recorded = vi.spyOn(recording, 'recordWholeCall');
    enter(1, { matchUpStatus, winningSide: 1 }, true);
    const calls = recorded.mock.calls.length;
    recorded.mockRestore();
    expect(calls).toBe(0);

    const loser = defined(match(1).sides?.find((side) => side.sideNumber === 2));
    const players = loser.lineUp?.map(({ participantId }) => participantId);
    expect(players?.length).toBeGreaterThan(0);
    const reached = duals().filter(
      (m) => m.structureId !== mainId && m.sides?.some((side) => side.participantId === loser.participantId),
    );
    expect(new Set(reached.map((m) => m.structureId)).size).toBeGreaterThan(1);
    for (const { sides } of reached)
      expect(
        sides?.find((side) => side.participantId === loser.participantId)?.lineUp?.map((each) => each.participantId),
      ).toEqual(players);
  });
});
