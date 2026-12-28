import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { afterEach, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { FEED_IN_CHAMPIONSHIP_TO_SF, MODIFIED_FEED_IN_CHAMPIONSHIP } from '@Constants/drawDefinitionConstants';
import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { SideExitProvenance } from '@Types/tournamentTypes';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'waiting-team';
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};
const duals = () => (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((m) => m.tieMatchUps);
const main = (roundNumber: number, roundPosition: number) =>
  defined(
    duals().find(
      (m) => m.structureName === 'Main' && m.roundNumber === roundNumber && m.roundPosition === roundPosition,
    ),
  );
const enter = (matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus?: boolean) =>
  expect(engine.setMatchUpStatus({ matchUpId, propagateExitStatus, outcome, drawId }).success).toBe(true);
const picture = (without: string) =>
  duals()
    .filter((m) => m.matchUpId !== without)
    .map((m) => [
      `${m.structureName} ${m.roundNumber}/${m.roundPosition}`,
      m.matchUpStatus,
      m.winningSide,
      m.sides?.map((side) => [side.participantId, !!side.bye]),
      Object.values((m.sideExitProvenance ?? {}) as SideExitProvenance).map((receipt) => [
        receipt.matchUpStatus,
        receipt.previousMatchUpStatus,
      ]),
    ]);

afterEach(() => vi.restoreAllMocks());

/**
 * A team waits in its next match, where one line was already called off. Its opponent wins by an exit, and the loser of
 * that match meets another exit in the consolation: the draw is the same as without that line.
 */
const cases = [FEED_IN_CHAMPIONSHIP_TO_SF, MODIFIED_FEED_IN_CHAMPIONSHIP].flatMap((drawType) =>
  ([WALKOVER, DEFAULTED] as const).flatMap((status) =>
    ([DOUBLE_WALKOVER, DOUBLE_DEFAULT] as const).map((lineStatus) => ({ drawType, status, lineStatus })),
  ),
);
it.each(cases)(
  '$drawType: a $status brings the opponent, a line is a $lineStatus',
  ({ drawType, status, lineStatus }) => {
    const play = (calledOff: boolean) => {
      mocks.generateTournamentRecord({
        drawProfiles: [{ participantsCount: 5, drawSize: 8, drawType, drawId, tieFormat, eventType: TEAM } as any],
        nonRandom: 67002921,
        setState: true,
      });
      engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
      const waiting = main(2, 2);
      expect(waiting.sides?.filter((side) => side.participantId)).toHaveLength(1);
      if (calledOff) enter(defined(waiting.tieMatchUps?.[0]).matchUpId, { matchUpStatus: lineStatus });
      enter(main(2, 1).matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 }, true);
      const feeder = defined(
        duals().find((m) => m.winnerMatchUpId === waiting.matchUpId && !m.winningSide && m.matchUpStatus !== 'BYE'),
      );
      const recorded = vi.spyOn(recording, 'recordWholeCall');
      enter(feeder.matchUpId, { matchUpStatus: status, winningSide: 2 }, true);
      expect(recorded).not.toHaveBeenCalled();
      expect(main(2, 2).sides?.every((side) => side.participantId)).toBe(true);
      return picture(waiting.matchUpId);
    };
    const without = play(false);
    expect(play(true)).toEqual(without);
    expect(main(2, 2).tieMatchUps?.[0].matchUpStatus).toBe(lineStatus);
    expect(main(2, 2).winningSide).toBeUndefined();
  },
);
