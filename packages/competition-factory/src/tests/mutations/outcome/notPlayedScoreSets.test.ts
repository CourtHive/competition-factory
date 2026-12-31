import { at, drawId, generate, generateTeams, lines, standing } from './ruleExamples/standingDraw';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, expect, it, vi } from 'vitest';
import { retainEnteredLineUps, snapshot, stored } from './clearRecord';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { NOT_PLAYED, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { MODIFY_DRAW_DEFINITION, MODIFY_MATCHUP, UPDATE_INCONTEXT_MATCHUP } from '@Constants/topicConstants';
import { DOUBLES, SINGLES } from '@Constants/eventConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const clear: MatchUpOutcome = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] } };

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

function apply(matchUpId: string, outcome: MatchUpOutcome) {
  const prepared = structuredClone(storedRecord());
  const rec = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
  const call = playCall({ prepared, params: { drawId, matchUpId, outcome } });
  expect(call.result.success).toBe(true);
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  expect(rec).not.toHaveBeenCalled();
  expect(old).not.toHaveBeenCalled();
  return call;
}

const scores = [
  { matchUpFormat: 'SET3-S:6/TB7', set: { side1Score: 3, side2Score: 1 } },
  { matchUpFormat: 'SET3-S:6/TB7', set: { side1Score: 6, side2Score: 1, winningSide: 1 } },
  { matchUpFormat: 'INN1-S:TB10', set: { side1TiebreakScore: 10, side2TiebreakScore: 8 } },
  { matchUpFormat: 'SET2XA-S:TB10', set: { side1TiebreakScore: 10, side2TiebreakScore: 8 } },
] as const;
it.each([SINGLES, DOUBLES].flatMap((eventType) => scores.map((item) => ({ ...item, eventType }))))(
  'sets NOT_PLAYED without the submitted points in $eventType $matchUpFormat $set',
  ({ eventType, matchUpFormat, set }) => {
    setClock('2026-10-25T00:01:00.000Z');
    const start = () => {
      generate({ drawSize: 4, eventType, matchUpFormat });
      return at('Main', 1).matchUpId;
    };
    const id = start();
    const score = { sets: [{ setNumber: 1, ...set }] };
    const { result, notices } = apply(id, { matchUpStatus: NOT_PLAYED, score });
    expect(result).toStrictEqual({ success: true, connectedStructures: undefined });
    expect(notices.map((item) => item.split(' ')[0])).toStrictEqual([
      MODIFY_DRAW_DEFINITION,
      MODIFY_MATCHUP,
      UPDATE_INCONTEXT_MATCHUP,
    ]);
    expect(stored(id).matchUpStatus).toBe(NOT_PLAYED);
    expect(stored(id).score).toStrictEqual({ scoreStringSide1: '', scoreStringSide2: '' });
    expect(stored(id)).not.toHaveProperty('winningSide');
    expect(stored(id)).not.toHaveProperty('sideExitProvenance');
    apply(id, clear);
    expect(stored(id).matchUpStatus).toBe(TO_BE_PLAYED);
    const open = standing();
    const raw = snapshot().record;
    const fresh = start();
    expect(standing()).toStrictEqual(open);
    apply(fresh, clear);
    expect(snapshot().record).toStrictEqual(raw);
  },
);

it.each(['dual', 'line'])('sets NOT_PLAYED on a team %s and clears it again', (kind) => {
  setClock('2026-10-25T00:01:00.000Z');
  const start = () => {
    generateTeams({ drawSize: 2 });
    const dual = at('Main', 1);
    const target = kind === 'line' ? defined(lines(dual)[0]) : dual;
    return { id: target.matchUpId, dualId: dual.matchUpId };
  };
  const fresh = start();
  const open = standing();
  // Match the draw's factory stamp with the same public clear.
  apply(fresh.id, clear);
  const raw = snapshot();
  const { id, dualId } = start();
  const score = { sets: [{ setNumber: 1, side1Score: 3, side2Score: 1 }] };
  const { result, notices } = apply(id, { matchUpStatus: NOT_PLAYED, score });
  expect(result).toStrictEqual({ success: true, connectedStructures: undefined });
  expect(notices.map((item) => item.split(' ')[0])).toStrictEqual([
    MODIFY_DRAW_DEFINITION,
    MODIFY_MATCHUP,
    ...(kind === 'line' ? [MODIFY_MATCHUP] : []),
    UPDATE_INCONTEXT_MATCHUP,
  ]);
  expect(stored(id)).toMatchObject({
    matchUpStatus: NOT_PLAYED,
    score: { scoreStringSide1: '', scoreStringSide2: '' },
  });
  expect(stored(id)).not.toHaveProperty('winningSide');
  expect(stored(id)).not.toHaveProperty('sideExitProvenance');
  if (kind === 'line') expect(stored(dualId).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(stored(dualId)).not.toHaveProperty('winningSide');
  apply(id, clear);
  expect(stored(id).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(standing()).toStrictEqual(open);
  // Entering even an unplayed result stores the teams' actual line-ups.
  retainEnteredLineUps(raw, 1);
  expect(snapshot().record).toStrictEqual(raw.record);
});

// A projected set can otherwise contribute games to the dual even
// though the line will have no points. Check the public result here
// independently of which writer is used.
it('does not count discarded games in a dual tallied by games', () => {
  setClock('2026-10-25T00:01:00.000Z');
  generateTeams({
    drawSize: 4,
    tieFormat: {
      collectionDefinitions: [
        {
          collectionId: 'singles',
          collectionName: 'Singles',
          matchUpType: SINGLES,
          matchUpFormat: 'SET3-S:6/TB7',
          matchUpCount: 3,
          scoreValue: 1,
        },
      ],
      winCriteria: { aggregateValue: true },
    },
  });
  const dual = at('Main', 1);
  const { matchUpId } = defined(lines(dual)[0]);
  const open = standing();
  const prepared = structuredClone(storedRecord());
  const score = { sets: [{ setNumber: 1, side1Score: 1, side2Score: 2 }] };
  const call = playCall({ prepared, params: { drawId, matchUpId, outcome: { matchUpStatus: NOT_PLAYED, score } } });
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  expect(call.result).toStrictEqual({ success: true, connectedStructures: undefined });
  expect(stored(matchUpId).score).toStrictEqual({ scoreStringSide1: '', scoreStringSide2: '' });
  expect(stored(dual.matchUpId).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(stored(dual.matchUpId)).not.toHaveProperty('score');
  apply(matchUpId, clear);
  expect(standing()).toStrictEqual(open);
});
