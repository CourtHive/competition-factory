import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS, FIRST_ROUND_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';

/** A team's walkover carried straight to a match, or past a BYE to it, stands through line results in either place. */
const drawId = 'lines-past-a-walkover';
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
  expect(playFixtureResult({ matchUpId, outcome, drawId, propagateExitStatus }).success).toBe(true);

const carried: MatchUpOutcome = { matchUpStatus: WALKOVER, winningSide: 1 };
const nobody: MatchUpOutcome = { matchUpStatus: DOUBLE_WALKOVER };
type Entry = [roundPosition: number, outcome: MatchUpOutcome];
/** the teams that lose the second and fourth matches, or the first and second, meet in the consolation */
const routes: Record<string, { both: Entry[]; one: Entry[]; exited: number }> = {
  directly: {
    both: [
      [1, carried],
      [2, carried],
    ],
    one: [
      [1, { winningSide: 1 }],
      [2, carried],
    ],
    exited: 2,
  },
  'past a bye': {
    both: [
      [1, nobody],
      [2, carried],
      [3, nobody],
      [4, carried],
    ],
    one: [
      [1, nobody],
      [2, carried],
      [3, nobody],
      [4, { winningSide: 1 }],
    ],
    exited: 2,
  },
};

function meeting(drawType: string, entries: Entry[], exited: number) {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawType, drawId, tieFormat, eventType: TEAM } as any],
    nonRandom: 1,
    setState: true,
  });

  generateAndAttachLineUps(engine, { useDefaultEventRanking: true, drawId } as any);
  const team = defined(opening(exited).sides?.[1].participantId);
  for (const [roundPosition, outcome] of entries) enter(opening(roundPosition).matchUpId, outcome, true);
  const { matchUpId } = defined(
    duals().find(
      (m) =>
        !['Main', 'East'].includes(m.structureName ?? '') &&
        m.sides?.some((side) => side.participantId === team) &&
        m.sides?.filter((side) => side.participantId).length === 2,
    ),
  );
  const met = () => defined(duals().find((m) => m.matchUpId === matchUpId));
  const side = defined(met().sides?.find((s) => s.participantId === team)?.sideNumber);
  const play = (line: number, winningSide: number) =>
    enter(defined(met().tieMatchUps?.[line]).matchUpId, { winningSide }, true);
  return { met, side, play, team };
}

describe.each([FIRST_ROUND_LOSER_CONSOLATION, COMPASS])('%s', (drawType) => {
  describe.each(Object.entries(routes))('walkovers carried %s', (_route, { both, one, exited }) => {
    it('lines won where two exits met leave both receipts in place', () => {
      const recorded = vi.spyOn(recording, 'recordWholeCall');
      const { met, side, play } = meeting(drawType, both, exited);
      const receipts = structuredClone(met().sideExitProvenance);
      for (const line of [0, 1]) {
        play(line, side);
        expect(met().tieMatchUps?.[line].winningSide).toBe(side);
        expect(met().matchUpStatus).toBe(DOUBLE_WALKOVER);
        expect(met().winningSide).toBeUndefined();
        expect(met().sideExitProvenance).toStrictEqual(receipts);
      }
      expect(recorded).not.toHaveBeenCalled();
      recorded.mockRestore();
    });

    it('the team with the walkover keeps its place when the other team wins two lines', () => {
      const { met, side, play, team } = meeting(drawType, one, exited);
      expect([met().matchUpStatus, met().winningSide]).toEqual([WALKOVER, 3 - side]);
      const onward = () =>
        duals()
          .find((m) => m.matchUpId === met().winnerMatchUpId)
          ?.sides?.map((s) => s.participantId);
      const before = onward();
      play(0, side);
      play(1, side);
      expect([met().matchUpStatus, met().winningSide]).toEqual([WALKOVER, 3 - side]);
      expect(onward()).toEqual(before);
      if (before) expect(before).not.toContain(team);
    });
  });
});
