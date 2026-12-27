import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { COMPLETED, DOUBLE_WALKOVER, IN_PROGRESS, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS, FIRST_ROUND_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';

/** A team's walkover carried straight to a match, or past a BYE to it, gives way to the lines played there alike. */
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
  expect(engine.setMatchUpStatus({ matchUpId, outcome, drawId, propagateExitStatus }).success).toBe(true);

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
  engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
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
    it('a line played where two of them met puts the match in progress', () => {
      const recorded = vi.spyOn(recording, 'recordWholeCall');
      const { met, side, play } = meeting(drawType, both, exited);
      expect(met().matchUpStatus).toBe(DOUBLE_WALKOVER);
      play(0, side);
      expect([met().matchUpStatus, met().winningSide]).toEqual([IN_PROGRESS, undefined]);

      // each source can still be corrected to a win of the same team, which moves nobody
      enter(opening(exited).matchUpId, { winningSide: 1 }, false);
      expect(met().matchUpStatus).toBe(IN_PROGRESS);
      play(1, side);
      expect([met().matchUpStatus, met().winningSide]).toEqual([COMPLETED, side]);
      expect(recorded.mock.calls.length).toBeLessThanOrEqual(1);
      recorded.mockRestore();
    });

    it('the team carried there wins the match by its lines, and goes on', () => {
      const { met, side, play, team } = meeting(drawType, one, exited);
      expect([met().matchUpStatus, met().winningSide]).toEqual([WALKOVER, 3 - side]);
      play(0, side);
      play(1, side);
      expect([met().matchUpStatus, met().winningSide]).toEqual([COMPLETED, side]);
      const next = duals().find((m) => m.matchUpId === met().winnerMatchUpId);
      if (next) expect(next.sides?.some((s) => s.participantId === team)).toBe(true);
    });
  });
});
