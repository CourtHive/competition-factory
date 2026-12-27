import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { DEFAULTED, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { DrawTypeUnion } from '@Types/tournamentTypes';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';
import {
  COMPASS,
  FEED_IN_CHAMPIONSHIP,
  FIRST_ROUND_LOSER_CONSOLATION,
  OLYMPIC,
} from '@Constants/drawDefinitionConstants';

const drawId = 'team-exit-changes-label';
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};
const duals = () => (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((m) => m.tieMatchUps);
type Entry = [roundNumber: number, roundPosition: number, outcome: MatchUpOutcome, carried: boolean];

function play(drawType: DrawTypeUnion, entries: Entry[]) {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawType, drawId, tieFormat, eventType: TEAM } as any],
    nonRandom: 1,
    setState: true,
  });
  engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
  for (const [roundNumber, roundPosition, outcome, propagateExitStatus] of entries) {
    const { matchUpId } = defined(
      duals().find(
        (m) =>
          ['Main', 'East'].includes(m.structureName ?? '') &&
          m.roundNumber === roundNumber &&
          m.roundPosition === roundPosition,
      ),
    );
    expect(engine.setMatchUpStatus({ matchUpId, outcome, drawId, propagateExitStatus }).success).toBe(true);
  }
  return duals().map((m) => [
    `${m.structureName} ${m.roundNumber}/${m.roundPosition}`,
    m.matchUpStatus,
    m.winningSide,
    m.sideExitProvenance,
    m.sides?.map((side) => [side.participantId, side.bye]),
  ]);
}

const won: MatchUpOutcome = { winningSide: 1 };
const exit = (matchUpStatus: typeof WALKOVER | typeof DEFAULTED): MatchUpOutcome => ({ matchUpStatus, winningSide: 1 });

describe.each([FEED_IN_CHAMPIONSHIP, FIRST_ROUND_LOSER_CONSOLATION, COMPASS, OLYMPIC] as const)('%s', (drawType) => {
  describe.each([
    ['an opponent beaten', [1, 1, won, false]],
    ['an opponent whose walkover was carried', [1, 1, exit(WALKOVER), true]],
    ['nobody', [1, 1, { matchUpStatus: DOUBLE_WALKOVER }, true]],
  ] as [string, Entry][])('the losing team meets %s', (_name, beside) => {
    describe.each([
      ['the winner has not played on', []],
      ['the winner has played on', [[2, 1, won, false]]],
    ] as [string, Entry[]][])('%s', (_played, onward) => {
      it.each([
        [WALKOVER, DEFAULTED],
        [DEFAULTED, WALKOVER],
      ] as const)('a carried %s changed to %s is carried on as that', (from, to) => {
        const opened = beside[2].matchUpStatus === DOUBLE_WALKOVER ? [] : onward;
        const fresh = play(drawType, [beside, [1, 2, exit(to), true], ...opened]);
        const recorded = vi.spyOn(recording, 'recordWholeCall');
        const changed = play(drawType, [beside, [1, 2, exit(from), true], ...opened, [1, 2, exit(to), true]]);
        expect(changed).toEqual(fresh);
        expect(recorded).not.toHaveBeenCalled();
        recorded.mockRestore();
      });
    });
  });

  it.each([WALKOVER, DEFAULTED] as const)('%s entered again as not carried is taken back', (matchUpStatus) => {
    const before: Entry[] = [[1, 1, won, false]];
    const onward: Entry = [2, 1, won, false];
    const fresh = play(drawType, [...before, [1, 2, exit(matchUpStatus), false], onward]);
    const carried: Entry[] = [...before, [1, 2, exit(matchUpStatus), true], onward];
    expect(play(drawType, [...carried, [1, 2, exit(matchUpStatus), false]])).toEqual(fresh);
  });
});
