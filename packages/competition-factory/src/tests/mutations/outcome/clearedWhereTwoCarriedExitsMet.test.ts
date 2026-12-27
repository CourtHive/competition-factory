import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { DEFAULTED, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { DrawTypeUnion } from '@Types/tournamentTypes';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { SINGLES, TEAM } from '@Constants/eventConstants';
import {
  COMPASS,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  OLYMPIC,
} from '@Constants/drawDefinitionConstants';

/**
 * A double exit can be entered, by two competitors who are there, or produced, where nobody comes, or two competitors
 * whose exits were carried on meet. Only an entered one is a result that holds what came before it.
 */
const drawId = 'two-carried-exits';
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};
const drawn = () => (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((m) => !m.collectionId);
const opening = (roundPosition: number) =>
  defined(
    drawn().find(
      (m) =>
        ['Main', 'East'].includes(m.structureName ?? '') && m.roundNumber === 1 && m.roundPosition === roundPosition,
    ),
  );
const consolation = () =>
  defined(drawn().find((m) => ['Consolation', 'West'].includes(m.structureName ?? '') && m.roundNumber === 1));
const enter = (matchUpId: string, outcome: MatchUpOutcome) =>
  engine.setMatchUpStatus({ propagateExitStatus: true, matchUpId, outcome, drawId });
const exit = (matchUpStatus: typeof WALKOVER | typeof DEFAULTED): MatchUpOutcome => ({ matchUpStatus, winningSide: 1 });
const cleared: MatchUpOutcome = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, winningSide: undefined };

function play(eventType: string, drawType: DrawTypeUnion, entries: [number, MatchUpOutcome][]) {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawType, drawId, eventType, ...(eventType === TEAM && { tieFormat }) } as any],
    nonRandom: 1,
    setState: true,
  });
  engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
  for (const [roundPosition, outcome] of entries)
    expect(enter(opening(roundPosition).matchUpId, outcome).success).toBe(true);
}
const standing = () =>
  drawn().map((m) => [
    `${m.structureName} ${m.roundNumber}/${m.roundPosition}`,
    m.matchUpStatus,
    m.winningSide,
    m.drawPositions,
    m.sideExitProvenance,
    m.sides?.map((side) => [side.participantId, side.bye]),
  ]);

describe.each([SINGLES, TEAM])('%s', (eventType) => {
  describe.each([COMPASS, FEED_IN_CHAMPIONSHIP, FIRST_MATCH_LOSER_CONSOLATION, OLYMPIC] as const)('%s', (drawType) => {
    it.each([
      [WALKOVER, WALKOVER],
      [WALKOVER, DEFAULTED],
      [DEFAULTED, DEFAULTED],
    ] as const)('a carried %s and %s meet, and either match before them is cleared', (first, second) => {
      for (const clearing of [1, 2]) {
        const entries: [number, MatchUpOutcome][] = [
          [1, exit(first)],
          [2, exit(second)],
        ];
        play(eventType, drawType, [entries[2 - clearing]]);
        const fresh = standing();
        play(eventType, drawType, entries);
        const recorded = vi.spyOn(recording, 'recordWholeCall');
        expect(enter(opening(clearing).matchUpId, cleared).success).toBe(true);
        expect(recorded).not.toHaveBeenCalled();
        recorded.mockRestore();
        expect(standing()).toEqual(fresh);
      }
    });

    it('a double walkover entered there holds both', () => {
      play(eventType, drawType, [
        [1, { winningSide: 1 }],
        [2, { winningSide: 1 }],
      ]);
      expect(enter(consolation().matchUpId, { matchUpStatus: DOUBLE_WALKOVER }).success).toBe(true);
      for (const clearing of [1, 2]) expect(enter(opening(clearing).matchUpId, cleared).error).toBeDefined();
    });
  });
});
