import { at, clear, drawId, generate, matches, played, standing, winnerGoesTo } from './ruleExamples/standingDraw';
import { feederReceiptKey } from '@Helpers/drawTopology/feederReceipts';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { threeSingles } from './ruleExamples/teamFreshDraw';
import { afterEach, describe, expect, it } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import { draw, stored } from './clearRecord';

// constants and types
import { FEED_IN_CHAMPIONSHIP, MAIN, OLYMPIC, QUALIFYING } from '@Constants/drawDefinitionConstants';
import {
  ABANDONED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  RETIRED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  setClock();
  engine.reset();
});

function submitTo(matchUpId: string, outcome: MatchUpOutcome | typeof clear) {
  const prepared = structuredClone(storedRecord());
  const call = playCall({ prepared, params: { drawId, matchUpId, outcome } });
  expect(call.arrayStack).toBe(true);
  expect(call.result.success, JSON.stringify(call.result)).toBe(true);
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  return call.result;
}

// Compare the positions, receipts and results as stored, including absent keys and the result of each line.
function results() {
  const fields = [
    'drawPositions',
    'winningSide',
    'matchUpStatus',
    'score',
    'sideExitProvenance',
    'matchUpStatusCodes',
    'disableAutoCalc',
  ];
  const read = (m: object) => Object.fromEntries(Object.entries(m).filter(([key]) => fields.includes(key)));
  return structuredClone(
    matches().map(({ matchUpId }) => {
      const match = stored(matchUpId);
      return { matchUpId, ...read(match), lines: match.tieMatchUps?.map(read) };
    }),
  );
}

describe.each([SINGLES, DOUBLES, TEAM])('%s settles a numbered position before assignment', (eventType) => {
  function open(size: number, assigned: boolean, bye?: number) {
    setSubscriptions({ subscriptions: {} });
    setClock('2026-10-25T00:01:00.000Z');
    generate(
      { eventType, drawSize: size, automated: false, ...(eventType === TEAM && { tieFormat: threeSingles }) },
      { scoring: { requireParticipantsForScoring: false } },
    );
    const { structureId } = at('Main', 1);
    if (assigned) {
      const entries = defined(engine.getEvent({ drawId }).event?.entries);
      for (const [i, { participantId }] of entries.entries()) {
        if (i + 1 === bye) continue;
        expect(engine.assignDrawPosition({ drawId, structureId, drawPosition: i + 1, participantId }).success).toBe(
          true,
        );
      }
    }
    if (bye) expect(engine.assignDrawPositionBye({ drawId, structureId, drawPosition: bye }).success).toBe(true);
  }

  function submit(position: number, outcome: MatchUpOutcome | typeof clear) {
    const reply = submitTo(at('Main', 1, position).matchUpId, outcome);
    return { reply, state: results() };
  }

  it('awards the place that passed a bye and withdraws the award on clear', () => {
    const exit: MatchUpOutcome = { matchUpStatus: DOUBLE_DEFAULT };
    open(8, true, 1);
    const awarded = submit(2, exit);
    open(8, false, 1);
    const before = results();
    expect(submit(2, exit)).toStrictEqual(awarded);
    const target = winnerGoesTo(at('Main', 1, 2));
    expect(stored(target.matchUpId)).toMatchObject({ drawPositions: [2], winningSide: 1, matchUpStatus: DEFAULTED });
    expect(stored(winnerGoesTo(target).matchUpId).drawPositions).toStrictEqual([2]);
    expect(submit(2, clear).state).toStrictEqual(before);
  });

  it('keeps a qualifier reservation pending after a bye', () => {
    open(8, false);
    const { structureId } = at('Main', 1);
    expect(engine.assignDrawPosition({ drawId, structureId, drawPosition: 2, qualifier: true }).success).toBe(true);
    expect(engine.assignDrawPositionBye({ drawId, structureId, drawPosition: 1 }).success).toBe(true);
    submit(2, { matchUpStatus: DOUBLE_DEFAULT });
    const target = winnerGoesTo(at('Main', 1, 2));
    const held = stored(target.matchUpId);
    expect(held.drawPositions).toStrictEqual([2]);
    expect(held.winningSide).toBeUndefined();
    const sourceMatchUpId = at('Main', 1, 2).matchUpId;
    expect(held.sideExitProvenance).toStrictEqual({
      [feederReceiptKey('winner', defined(structureId), sourceMatchUpId)]: {
        matchUpStatus: DEFAULTED,
        previousMatchUpStatus: DOUBLE_DEFAULT,
        sourceMatchUpId,
      },
    });
    expect(stored(winnerGoesTo(target).matchUpId).drawPositions).toStrictEqual([2]);
  });

  const cases: [number, number, MatchUpOutcome, MatchUpOutcome][] = [
    [8, 1, { winningSide: 1, matchUpStatus: DEFAULTED }, { matchUpStatus: DOUBLE_WALKOVER }],
    [4, 2, { winningSide: 1, matchUpStatus: WALKOVER }, { matchUpStatus: DOUBLE_WALKOVER }],
    [8, 2, { winningSide: 2, matchUpStatus: WALKOVER }, { matchUpStatus: DOUBLE_DEFAULT }],
    [
      8,
      1,
      eventType === TEAM ? { ...played(2, '6-1 2-1'), matchUpStatus: RETIRED } : played(2),
      { matchUpStatus: DOUBLE_DEFAULT },
    ],
  ];
  for (const [size, position, win, exit] of cases) {
    it(`keeps the winner of match ${position} on side ${win.winningSide} when ${exit.matchUpStatus} arrives last`, () => {
      const peer = 3 - position;
      open(size, true);
      const first = submit(position, win);
      const awarded = submit(peer, exit);

      open(size, false);
      const pending = submit(peer, exit);
      submit(position, win);
      const fresh = standing();
      expect(results()).toStrictEqual(awarded.state);

      open(size, false);
      expect(submit(position, win)).toStrictEqual(first);
      const target = winnerGoesTo(at('Main', 1, position));
      const settled = submit(peer, exit);
      expect(stored(target.matchUpId).winningSide).toBe(position);
      expect(settled).toStrictEqual(awarded);
      expect(standing()).toStrictEqual(fresh);

      expect(submit(peer, exit).state).toStrictEqual(awarded.state);
      expect(submit(peer, clear).state).toStrictEqual(first.state);
      expect(submit(peer, exit)).toStrictEqual(awarded);
      expect(submit(position, clear).state).toStrictEqual(pending.state);
    });
  }
});

// With positions 1, 3, ... named, the initial default sends position 2 without its player.
// The double exit beside it awards that position the next match. Changing the source to a
// walkover keeps both the position and the other feeder's receipt.
describe.each([
  { eventType: SINGLES, drawSize: 8, stage: MAIN },
  { eventType: SINGLES, drawSize: 16, stage: MAIN },
  { eventType: DOUBLES, drawSize: 8, stage: MAIN },
  { eventType: DOUBLES, drawSize: 16, stage: MAIN },
  { eventType: SINGLES, drawSize: 8, stage: QUALIFYING },
])('$eventType $stage of $drawSize beside a double exit', ({ eventType, drawSize, stage }) => {
  it.each([DOUBLE_DEFAULT, DOUBLE_WALKOVER] as const)(
    'keeps the award from %s when a default becomes a walkover',
    (matchUpStatus) => {
      function start() {
        setSubscriptions({ subscriptions: {} });
        setClock('2026-10-25T00:01:00.000Z');
        const qualifying = stage === QUALIFYING && {
          participantsCount: 6,
          qualifyingProfiles: [
            { roundTarget: 1, structureProfiles: [{ stageSequence: 1, drawSize: 8, qualifyingPositions: 2 }] },
          ],
        };
        generate(
          { eventType, drawSize, automated: false, ...qualifying },
          { scoring: { requireParticipantsForScoring: false } },
        );
        const first = (position: number) =>
          defined(matches().find((m) => m.stage === stage && m.roundNumber === 1 && m.roundPosition === position));
        const { structureId } = first(1);
        const entries = defined(draw().entries).filter((entry) => entry.entryStage === stage);
        for (let i = 0; i < drawSize; i += 2) {
          const participantId = defined(entries[i]).participantId;
          expect(engine.assignDrawPosition({ drawId, structureId, drawPosition: i + 1, participantId }).success).toBe(
            true,
          );
        }
        return first;
      }
      function play(correct: boolean) {
        const first = start();
        const target = winnerGoesTo(first(1));
        const send = (position: number, outcome: MatchUpOutcome) => submitTo(first(position).matchUpId, outcome);
        const win = { winningSide: 2, matchUpStatus: WALKOVER } as const;
        send(1, correct ? { winningSide: 2, matchUpStatus: DEFAULTED } : win);
        expect(stored(target.matchUpId).drawPositions).toStrictEqual([2]);
        expect(stored(target.matchUpId)).not.toHaveProperty('winningSide');
        send(2, { matchUpStatus });
        const key = (position: number) =>
          feederReceiptKey('winner', defined(target.structureId), first(position).matchUpId);
        function checkAward(awarded: ReturnType<typeof stored>, previousMatchUpStatus: string) {
          expect(awarded.drawPositions).toStrictEqual([2]);
          expect(awarded.winningSide).toBe(1);
          expect(awarded.sideExitProvenance).toStrictEqual({
            [key(1)]: { sourceMatchUpId: first(1).matchUpId, previousMatchUpStatus },
            [key(2)]: {
              sourceMatchUpId: first(2).matchUpId,
              previousMatchUpStatus: matchUpStatus,
              matchUpStatus: matchUpStatus === DOUBLE_DEFAULT ? DEFAULTED : WALKOVER,
            },
          });
        }
        if (correct) {
          const before = structuredClone(stored(target.matchUpId));
          send(1, win);
          checkAward(before, DEFAULTED);
        }
        checkAward(stored(target.matchUpId), WALKOVER);
        return { state: results(), standing: standing() };
      }
      const corrected = play(true);
      expect(corrected).toStrictEqual(play(false));
    },
  );
});

function enter(matchUpId: string, outcome: MatchUpOutcome | typeof clear, allowChangePropagation = false) {
  const prepared = structuredClone(storedRecord());
  const params = { drawId, matchUpId, outcome, propagateExitStatus: true, allowChangePropagation };
  const call = playCall({ prepared, params });
  expect(call.result.success, JSON.stringify(call.result)).toBe(true);
  expect(call.arrayStack).toBe(true);
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
}

function waitingForSide(matchUpId: string, drawPosition: number, status: typeof WALKOVER | typeof DEFAULTED) {
  const target = stored(matchUpId);
  expect(target.drawPositions).toStrictEqual([drawPosition]);
  expect(target.matchUpStatus).toBe(status);
  expect(target).not.toHaveProperty('winningSide');
  expect(Object.values(target.sideExitProvenance ?? {}).map((r) => r.matchUpStatus)).toStrictEqual([status]);
}

it('awards a local position through a BYE only when unnamed positions may win', () => {
  function award(assigned: boolean, required: boolean) {
    setSubscriptions({ subscriptions: {} });
    generate({ drawSize: 8 }, required ? undefined : { scoring: { requireParticipantsForScoring: false } });
    const structureId = at('Main', 1).structureId;
    for (const drawPosition of assigned ? [8] : [7, 8]) {
      expect(engine.removeDrawPositionAssignment({ drawId, structureId, drawPosition }).success).toBe(true);
    }
    expect(engine.assignDrawPositionBye({ drawId, structureId, drawPosition: 8, isPositionAction: true }).success).toBe(
      true,
    );
    const source = at('Main', 1, 3);
    const target = winnerGoesTo(source);
    enter(source.matchUpId, { matchUpStatus: DOUBLE_DEFAULT });
    if (!assigned && required) waitingForSide(target.matchUpId, 7, DEFAULTED);
    else expect(stored(target.matchUpId).winningSide).toBe(2);
    return results();
  }
  award(false, true);
  expect(award(false, false)).toStrictEqual(award(true, false));
});

const openPositions = {
  scoring: { requireParticipantsForScoring: false },
  progression: { doubleExitPropagateBye: false },
};

it('clearing the stopped match leaves a walkover waiting for a loser from another structure', () => {
  function run(stopped: boolean) {
    setSubscriptions({ subscriptions: {} });
    generate({ drawType: OLYMPIC, drawSize: 8, participantsCount: 7 }, openPositions);
    const target = at('West', 1, 2);
    if (stopped) enter(target.matchUpId, { matchUpStatus: ABANDONED }, true);
    const loss = { matchUpStatus: WALKOVER, winningSide: 2 } as const;
    enter(at('East', 1, 3).matchUpId, loss);
    enter(at('East', 1, 4).matchUpId, loss, true);
    if (stopped) enter(target.matchUpId, clear);
    waitingForSide(winnerGoesTo(target).matchUpId, 2, WALKOVER);
    return results();
  }
  expect(run(true)).toStrictEqual(run(false));
});

it('a reserved loser position remains open after passing a feed round through a BYE', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: FEED_IN_CHAMPIONSHIP, drawSize: 16, participantsCount: 11 }],
    policyDefinitions: openPositions,
    nonRandom: 21123326,
    setState: true,
  });
  enter(at('Main', 2, 3).matchUpId, { winningSide: 2 });
  enter(at('Main', 1, 7).matchUpId, { matchUpStatus: DOUBLE_DEFAULT });
  enter(at('Main', 1, 4).matchUpId, { winningSide: 1 });
  const source = at('Consolation', 2, 2);
  enter(source.matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
  waitingForSide(winnerGoesTo(source).matchUpId, 9, WALKOVER);
});
