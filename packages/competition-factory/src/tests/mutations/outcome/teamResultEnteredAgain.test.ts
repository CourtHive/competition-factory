import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { DEFAULTED, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS, FEED_IN_CHAMPIONSHIP } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'team-result-entered-again';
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
  ).matchUpId;
const enter = (roundPosition: number, outcome: MatchUpOutcome, propagateExitStatus?: boolean) =>
  expect(engine.setMatchUpStatus({ matchUpId: opening(roundPosition), outcome, drawId, propagateExitStatus })).toEqual(
    expect.objectContaining({ success: true }),
  );
const standing = () =>
  duals().map((m) => [
    `${m.structureName} ${m.roundNumber}/${m.roundPosition}`,
    m.matchUpStatus,
    m.winningSide,
    m.sideExitProvenance,
    m.sides?.map((side) => [side.participantId, side.bye]),
  ]);
const lineUps = () =>
  duals().flatMap((m) =>
    (m.sides ?? []).flatMap((side) => (side.lineUp ? [[m.matchUpId, side.sideNumber, side.lineUp]] : [])),
  );

const walkover = { matchUpStatus: WALKOVER, winningSide: 1 };

describe.each([FEED_IN_CHAMPIONSHIP, COMPASS] as const)('%s', (drawType) => {
  it.each([
    ['a carried walkover, the opponent not known', [], [walkover, true], undefined],
    ['a carried walkover, the opponent carried there too', [[2, walkover, true]], [walkover, true], undefined],
    [
      'a carried default beside a bye',
      [[2, { matchUpStatus: DOUBLE_WALKOVER }, true]],
      [{ matchUpStatus: DEFAULTED, winningSide: 1 }, true],
      undefined,
    ],
    ['a win, the opponent awarded the next match', [[2, walkover, true]], [{ winningSide: 1 }, undefined], undefined],
    [
      'a win, the opponent awarded the next match, carrying asked for',
      [[2, walkover, true]],
      [{ winningSide: 1 }, undefined],
      true,
    ],
  ] as [string, [number, MatchUpOutcome, boolean][], [MatchUpOutcome, boolean | undefined], boolean | undefined][])(
    '%s: no team, result or exit changes',
    (_name, others, [outcome, carry], again) => {
      mocks.generateTournamentRecord({
        drawProfiles: [{ drawSize: 8, drawType, drawId, tieFormat, eventType: TEAM } as any],
        nonRandom: 1,
        setState: true,
      });
      engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
      generateAndAttachLineUps(engine, { useDefaultEventRanking: true, drawId } as any);
      for (const other of others) enter(...other);
      enter(1, outcome, carry);
      const before = standing();
      const held = lineUps();

      const recorded = vi.spyOn(recording, 'recordWholeCall');
      enter(1, outcome, again);
      const calls = recorded.mock.calls.length;
      recorded.mockRestore();
      expect(standing()).toEqual(before);
      expect(lineUps()).toEqual(expect.arrayContaining(held));
      expect(calls).toBe(0);
    },
  );
});
