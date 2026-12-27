import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { DEFAULTED, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { DrawTypeUnion, EventTypeUnion } from '@Types/tournamentTypes';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { SINGLES, TEAM } from '@Constants/eventConstants';
import {
  COMPASS,
  FEED_IN_CHAMPIONSHIP,
  FIRST_ROUND_LOSER_CONSOLATION,
  OLYMPIC,
} from '@Constants/drawDefinitionConstants';

const drawId = 'carried-exit-changes-status';
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};
const drawn = () => (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((m) => !m.collectionId);
type Entry = [roundNumber: number, roundPosition: number, outcome: MatchUpOutcome, carried?: boolean];

function play(eventType: EventTypeUnion, drawType: DrawTypeUnion, entries: Entry[]) {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawType, drawId, eventType, ...(eventType === TEAM && { tieFormat }) } as any],
    nonRandom: 1,
    setState: true,
  });
  engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
  for (const [roundNumber, roundPosition, outcome, propagateExitStatus] of entries) {
    const { matchUpId } = defined(
      drawn().find(
        (m) =>
          ['Main', 'East'].includes(m.structureName ?? '') &&
          m.roundNumber === roundNumber &&
          m.roundPosition === roundPosition,
      ),
    );
    const carry = propagateExitStatus === undefined ? {} : { propagateExitStatus };
    expect(engine.setMatchUpStatus({ matchUpId, outcome, drawId, ...carry }).success).toBe(true);
  }
  return drawn().map((m) => [
    `${m.structureName} ${m.roundNumber}/${m.roundPosition}`,
    m.matchUpStatus,
    m.winningSide,
    m.sideExitProvenance,
    m.sides?.map((side) => [side.participantId, side.bye]),
  ]);
}

const won: MatchUpOutcome = { winningSide: 1 };
const exit = (matchUpStatus: typeof WALKOVER | typeof DEFAULTED): MatchUpOutcome => ({ matchUpStatus, winningSide: 1 });

const draws = [FEED_IN_CHAMPIONSHIP, FIRST_ROUND_LOSER_CONSOLATION, COMPASS, OLYMPIC] as const;

describe.each(
  ([SINGLES, TEAM] as const).flatMap((eventType) => draws.map((drawType) => [eventType, drawType] as const)),
)('%s %s', (eventType, drawType) => {
  describe.each([
    ['an opponent beaten', [1, 1, won, false]],
    ['an opponent whose walkover was carried', [1, 1, exit(WALKOVER), true]],
    ['nobody', [1, 1, { matchUpStatus: DOUBLE_WALKOVER }, true]],
  ] as [string, Entry][])('the loser meets %s', (_name, beside) => {
    describe.each([
      ['the winner has not played on', []],
      ['the winner has played on', [[2, 1, won, false]]],
    ] as [string, Entry[]][])('%s', (_played, onward) => {
      it.each([
        [WALKOVER, DEFAULTED],
        [DEFAULTED, WALKOVER],
      ] as const)('a carried %s changed to %s', (from, to) => {
        const opened = beside[2].matchUpStatus === DOUBLE_WALKOVER ? [] : onward;
        const recorded = vi.spyOn(recording, 'recordWholeCall');
        // carried on under the new status, also where the call does not say; false takes it back
        for (const carry of [true, undefined, false]) {
          const fresh = play(eventType, drawType, [beside, [1, 2, exit(to), carry ?? true], ...opened]);
          const entries: Entry[] = [beside, [1, 2, exit(from), true], ...opened, [1, 2, exit(to), carry]];
          expect(play(eventType, drawType, entries), String(carry)).toEqual(fresh);
        }
        expect(recorded).not.toHaveBeenCalled();
        recorded.mockRestore();
      });
    });
  });

  it.each([WALKOVER, DEFAULTED] as const)('%s entered again as not carried is taken back', (matchUpStatus) => {
    const before: Entry[] = [[1, 1, won, false]];
    const onward: Entry = [2, 1, won, false];
    const fresh = play(eventType, drawType, [...before, [1, 2, exit(matchUpStatus), false], onward]);
    const carried: Entry[] = [...before, [1, 2, exit(matchUpStatus), true], onward];
    expect(play(eventType, drawType, [...carried, [1, 2, exit(matchUpStatus), false]])).toEqual(fresh);
  });
});
