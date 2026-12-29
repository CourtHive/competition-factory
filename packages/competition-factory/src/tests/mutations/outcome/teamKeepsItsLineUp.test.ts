import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { setSubscriptions } from '@Global/state/globalState';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { expect, it, vi } from 'vitest';
import { stored } from './clearRecord';

// constants and types
import { DOUBLE_ELIMINATION, FEED_IN_CHAMPIONSHIP } from '@Constants/drawDefinitionConstants';
import { BYE, DEFAULTED, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'keeps-its-line-up';
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};
const duals = () => (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((m) => m.tieMatchUps);
const enter = (roundPosition: number, outcome: MatchUpOutcome, propagateExitStatus: boolean) => {
  const { matchUpId } = defined(
    duals().find((m) => m.structureName === 'Main' && m.roundNumber === 1 && m.roundPosition === roundPosition),
  );
  expect(playFixtureResult({ propagateExitStatus, matchUpId, outcome, drawId }).success).toBe(true);
};
/** every team in every match, and whether it has a line-up there */
const seated = () =>
  new Map(
    duals().flatMap((m) =>
      (m.sides ?? [])
        .filter((side) => side.participantId)
        .map((side) => [`${m.matchUpId} ${side.participantId}`, !!side.lineUp?.length] as const),
    ),
  );

const changes: [string, MatchUpOutcome, boolean][] = [
  ['the same exit, not carried', { matchUpStatus: WALKOVER, winningSide: 1 }, false],
  ['a default, not carried', { matchUpStatus: DEFAULTED, winningSide: 1 }, false],
  ['a default, carried', { matchUpStatus: DEFAULTED, winningSide: 1 }, true],
  ['a played win', { winningSide: 1 }, false],
];

function start(drawType: string, byes: boolean) {
  const generated = mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, participantsCount: 6, drawType, drawId, tieFormat, eventType: TEAM } as any],
    nonRandom: 1,
    setState: true,
  });
  expect(generated.success).toBe(true);
  expect(generateAndAttachLineUps(engine, { useDefaultEventRanking: true, drawId }).success).toBe(true);
  if (byes) enter(2, { matchUpStatus: DOUBLE_WALKOVER }, true);
}

it.each(
  [DOUBLE_ELIMINATION, FEED_IN_CHAMPIONSHIP].flatMap((drawType) =>
    [false, true].flatMap((byes) => changes.map((change) => [drawType, byes, ...change] as const)),
  ),
)('%s, carried past byes %s: a walkover changed to %s leaves line-ups where the team stays', (...args) => {
  const [drawType, byes, , outcome, carry] = args;
  start(drawType, byes);
  enter(3, { matchUpStatus: WALKOVER, winningSide: 1 }, true);
  const before = seated();
  enter(3, outcome, carry);
  const after = seated();
  const lost = [...before].filter(([key, lineUp]) => lineUp && after.get(key) === false);
  expect(lost).toEqual([]);
});

it('clearing the walkover counts the lines and keeps the players at both places beyond the first bye', () => {
  function play(withWalkover: boolean) {
    start(DOUBLE_ELIMINATION, true);
    if (withWalkover) enter(3, { matchUpStatus: WALKOVER, winningSide: 1 }, true);
    const at = (name: string, round: number, position: number) =>
      stored(
        defined(
          duals().find((m) => m.structureName === name && m.roundNumber === round && m.roundPosition === position),
        ).matchUpId,
      );
    const source = at('Main', 1, 3);
    const targets = [at('Backdraw', 2, 1), at('Backdraw', 3, 1)];
    const [first, second] = defined(source.tieMatchUps);
    const win = (matchUpId: string) =>
      engine.setMatchUpStatus({
        drawId,
        matchUpId,
        propagateExitStatus: false,
        outcome: { winningSide: 1 },
      });
    expect(win(first.matchUpId)).toMatchObject({ success: true, tieMatchUpResult: { success: true } });
    expect(first.winningSide).toBe(1);
    expect(Object.hasOwn(second, 'winningSide')).toBe(false);
    if (withWalkover) {
      expect(source.matchUpStatus).toBe(WALKOVER);
      expect(source.winningSide).toBe(1);
      for (const target of targets) {
        expect(target.sides?.[1].lineUp).toHaveLength(3);
        expect(
          Object.values(target.sideExitProvenance ?? {}).some(
            (receipt) => receipt.sourceMatchUpId === source.matchUpId,
          ),
        ).toBe(true);
      }
    }
    expect(targets.map(({ drawPositions }) => drawPositions)).toStrictEqual([
      [2, 4],
      [3, 4],
    ]);
    const notified = vi.fn();
    setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: notified } });
    const record = vi.spyOn(recording, 'recordWholeCall');
    try {
      expect(win(second.matchUpId)).toMatchObject({ success: true });
      if (withWalkover) {
        expect(source.matchUpStatus).toBe(WALKOVER);
        expect(source).not.toHaveProperty('score');
        for (const target of targets) {
          expect(target.sides?.[1].lineUp).toHaveLength(3);
          expect(target.sideExitProvenance).toBeDefined();
        }
        notified.mockClear();
        enter(3, { matchUpStatus: TO_BE_PLAYED }, false);
      }
      expect(source).toMatchObject({ winningSide: 1, score: { scoreStringSide1: '2-0' } });
      expect(record).not.toHaveBeenCalled();
    } finally {
      record.mockRestore();
      setSubscriptions({ subscriptions: {} });
    }
    const notices = notified.mock.calls.flatMap(([batch]) => batch);
    expect(targets.map(({ matchUpStatus }) => matchUpStatus)).toEqual([BYE, TO_BE_PLAYED]);
    for (const target of targets) {
      expect(target.drawPositions).toContain(4);
      expect(Object.hasOwn(target, 'sideExitProvenance')).toBe(false);
      const updates = notices.filter(({ matchUp }) => matchUp?.matchUpId === target.matchUpId);
      expect(updates).toHaveLength(1);
      expect(target.sides?.[1].lineUp).toHaveLength(3);
      expect(updates[0].matchUp.sides[1].lineUp).toStrictEqual(target.sides?.[1].lineUp);
    }
    // A carried award can store display numbers. Compare the actual positions
    // and the players on each numbered side, including absent result fields.
    const fields = ['drawPositions', 'matchUpStatus', 'winningSide', 'score', 'sideExitProvenance'];
    return structuredClone(
      [source, first, second, ...targets].map((match) => ({
        ...Object.fromEntries(Object.entries(match).filter(([key]) => fields.includes(key))),
        sides: match.sides?.map((side) => ({
          sideNumber: side.sideNumber,
          ...('lineUp' in side && { lineUp: side.lineUp }),
        })),
      })),
    );
  }
  const corrected = play(true);
  const fresh = play(false);
  expect(corrected).toStrictEqual(fresh);
});
