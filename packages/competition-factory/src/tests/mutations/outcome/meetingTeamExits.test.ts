import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { drawId, frozenInstant, snapshot, stored } from './clearRecord';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import mocks from '@Assemblies/engines/mock';
import { afterEach, expect, it, vi } from 'vitest';

import { FIRST_ROUND_LOSER_CONSOLATION, MAIN } from '@Constants/drawDefinitionConstants';
import { WALKOVER, DOUBLE_WALKOVER, TO_BE_PLAYED, IN_PROGRESS, COMPLETED } from '@Constants/matchUpStatusConstants';
import { TEAM, SINGLES } from '@Constants/eventConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const tieFormat = {
  winCriteria: { valueGoal: 2 },
  collectionDefinitions: [
    {
      collectionName: 'Singles',
      collectionId: 'singles',
      matchUpType: SINGLES,
      matchUpFormat: 'SET3-S:6/TB7',
      matchUpCount: 3,
      matchUpValue: 1,
    },
  ],
};
afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  vi.useRealTimers();
});

function start(team: boolean) {
  const profile = {
    drawId,
    drawType: FIRST_ROUND_LOSER_CONSOLATION,
    drawSize: 8,
    ...(team ? { eventType: TEAM, tieFormat } : {}),
  };
  expect(mocks.generateTournamentRecord({ drawProfiles: [profile], nonRandom: 1, setState: true }).success).toBe(true);
  if (team) expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  const all = defined(engine.allDrawMatchUps({ drawId, inContext: true }).matchUps);
  const source = (p: number) =>
    defined(all.find((m) => !m.matchUpTieId && m.stage === MAIN && m.roundNumber === 1 && m.roundPosition === p));
  const origins = [source(1), source(2)];
  const seat = defined(origins[0].loserMatchUpId);
  expect(origins[1].loserMatchUpId).toBe(seat);
  const next = defined(stored(seat).winnerMatchUpId);
  return { origins, seat, next };
}

function enter(
  matchUpId: string,
  outcome: MatchUpOutcome,
  propagateExitStatus: boolean,
  doubleExitPropagateBye: boolean,
) {
  deleteNotices();
  const notice = vi.fn();
  setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: notice } });
  const result = engine.setMatchUpStatus({
    drawId,
    matchUpId,
    outcome,
    propagateExitStatus,
    policyDefinitions: { progression: { doubleExitPropagateBye } },
  });
  setSubscriptions({ subscriptions: {} });
  expect(result).toMatchObject({ success: true, stack: ['setMatchUpStatus'] });
  expect(result.error).toBeUndefined();
  const changed = notice.mock.calls.flatMap(([batch]) => batch).map(({ matchUp }) => matchUp.matchUpId);
  expect(changed).toContain(matchUpId);
  return changed;
}

type Order = { first: number; withdraw: number; byes: boolean };
function play(team: boolean, { first, withdraw, byes }: Order) {
  const { origins, seat, next } = start(team);
  const initial = structuredClone(storedRecord());
  const restore = (record: typeof initial) => expect(engine.setState(structuredClone(record)).success).toBe(true);
  const send = (index: number, carry: boolean) =>
    enter(origins[index].matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 }, carry, byes);
  const line = () => {
    const id = defined(stored(seat).tieMatchUps?.[0]).matchUpId;
    const outcome = mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 2 }).outcome;
    enter(id, outcome, true, byes);
    expect(stored(id)).toMatchObject({
      matchUpStatus: COMPLETED,
      winningSide: 2,
      score: { scoreStringSide2: '6-1 6-1' },
    });
  };
  const state = (carries: number[], withLine = false) => {
    const m = stored(seat);
    if (withLine)
      expect(m.tieMatchUps?.[0]).toMatchObject({
        winningSide: 2,
        matchUpStatus: COMPLETED,
        score: { scoreStringSide2: '6-1 6-1' },
      });
    const onward = stored(next);
    const both = carries.length === 2;
    const winner = carries.length === 1 ? 2 - carries[0] : undefined;
    const ordinary = withLine ? IN_PROGRESS : TO_BE_PLAYED;
    const awarded = both ? DOUBLE_WALKOVER : WALKOVER;
    expect(m.matchUpStatus).toBe(carries.length ? awarded : ordinary);
    expect(m.drawPositions).toStrictEqual([1, 2]);
    expect(m.winningSide).toBe(winner);
    if (!winner) expect(m).not.toHaveProperty('winningSide');
    if (!carries.length) expect(m).not.toHaveProperty('sideExitProvenance');
    const receipts = Object.values(m.sideExitProvenance ?? {});
    expect(receipts.map((r) => r.sourceMatchUpId).sort()).toEqual(carries.map((i) => origins[i].matchUpId).sort());
    for (const receipt of receipts) expect(receipt.matchUpStatus).toBe(WALKOVER);
    expect(onward.matchUpStatus).toBe(both ? WALKOVER : TO_BE_PLAYED);
    expect(onward).not.toHaveProperty('winningSide');
    if (both)
      expect(Object.values(defined(onward.sideExitProvenance))).toMatchObject([
        { sourceMatchUpId: seat, previousMatchUpStatus: DOUBLE_WALKOVER, matchUpStatus: WALKOVER },
      ]);
    else expect(onward).not.toHaveProperty('sideExitProvenance');
    const held = structuredClone(storedRecord());
    const cleared = team && !carries.length && !withLine;
    const after = snapshot();
    if (cleared) {
      // Only the corrected line-up stores these display fields. Check them against
      // the actual seats, then compare every other field with the new draw.
      const copy = defined(after.entities.get('match ' + seat)).content;
      const sides = defined('sides' in copy ? copy.sides : undefined);
      expect(sides).toHaveLength(2);
      for (const [i, side] of sides.entries()) {
        expect(side).toMatchObject({ drawPosition: m.drawPositions?.[i], displaySideNumber: i + 1 });
        if ('drawPosition' in side) delete side.drawPosition;
        if ('displaySideNumber' in side) delete side.displaySideNumber;
      }
    }
    restore(initial);
    send(0, carries.includes(0));
    send(1, carries.includes(1));
    if (withLine) line();
    if (cleared)
      for (const side of defined(stored(seat).sides)) {
        expect(side).not.toHaveProperty('drawPosition');
        expect(side).not.toHaveProperty('displaySideNumber');
      }
    expect(after.record).toStrictEqual(snapshot().record);
    restore(held);
    return [m.matchUpStatus, m.winningSide, m.drawPositions, onward.matchUpStatus, onward.drawPositions];
  };
  send(first, true);
  send(1 - first, false);
  const one = state([first]);
  const changed = send(1 - first, true);
  expect(changed).toEqual(expect.arrayContaining([seat, next]));
  const both = state([0, 1]);
  if (team) {
    const beforeLine = structuredClone(storedRecord());
    line();
    state([0, 1], true);
    send(withdraw, false);
    state([1 - withdraw], true);
    send(1 - withdraw, false);
    state([], true);
    restore(beforeLine);
  }
  send(withdraw, false);
  const other = state([1 - withdraw]);
  send(1 - withdraw, false);
  return [one, both, other, state([])];
}

it.each(
  [true, false].flatMap((byes) => [0, 1].flatMap((first) => [0, 1].map((withdraw) => ({ first, withdraw, byes })))),
)('carries both exits and takes each back, first $first, withdrawn $withdraw, double-exit BYEs $byes', (order) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(frozenInstant));
  const singles = play(false, order);
  expect(play(true, order)).toStrictEqual(singles);
});
