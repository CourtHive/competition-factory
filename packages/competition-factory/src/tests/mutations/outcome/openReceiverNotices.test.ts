import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, expect, it } from 'vitest';
import { at, clear, drawId, played } from './ruleExamples/standingDraw';
import { main, read, start } from './openReceiver';
import { stored } from './clearRecord';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { SINGLES, DOUBLES, TEAM } from '@Constants/eventConstants';
import {
  BYE,
  COMPLETED,
  DEFAULTED,
  DOUBLE_WALKOVER,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import { MODIFY_MATCHUP, MODIFY_POSITION_ASSIGNMENTS, MODIFY_DRAW_DEFINITION } from '@Constants/topicConstants';
import { CANNOT_CHANGE_OUTCOME } from '@Constants/errorConditionConstants';
import {
  COMPASS,
  DOUBLE_ELIMINATION,
  FIRST_MATCH_LOSER_CONSOLATION,
  LUCKY_DRAW,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  setClock();
});

const propagate = { propagateExitStatus: true };
const change = { allowChangePropagation: true };
const both = { matchUpStatus: DOUBLE_WALKOVER };
const blank = { scoreStringSide1: '', scoreStringSide2: '' };

function modified(notices: string[]) {
  return notices
    .filter((n) => n.startsWith(MODIFY_MATCHUP + ' '))
    .map((n) => JSON.parse(n.slice(MODIFY_MATCHUP.length + 1)).matchUp.matchUpId);
}

it('notifies the match still holding a bye when its losing feeder takes a default back', () => {
  const profile = { drawType: COMPASS, byes: [2], keep: (n: number) => n <= 5 };
  const { put, score } = start(profile);
  const east = at('East', 1, 3).matchUpId;
  const west = at('West', 1, 2).matchUpId;
  const south = at('South', 1).matchUpId;
  score(east, 2);
  put(west, { matchUpStatus: DEFAULTED, winningSide: 2 }, propagate);
  put(east, both);
  expect(stored(south).matchUpStatus).toBe(BYE);
  expect(Object.values(stored(south).sideExitProvenance ?? {})).toMatchObject([
    { sourceMatchUpId: west, matchUpStatus: DEFAULTED },
  ]);
  const call = put(east, played(2), change);
  expect(stored(south).matchUpStatus).toBe(BYE);
  expect(stored(south)).not.toHaveProperty('sideExitProvenance');
  expect(modified(call.notices).filter((id) => id === south)).toEqual([south]);
  const actual = read();
  start(profile).score(at('East', 1, 3).matchUpId, 2);
  expect(actual).toStrictEqual(read());
});

for (const [eventType, position, allowChangePropagation] of [
  [SINGLES, 2, true],
  [SINGLES, 1, false],
  [TEAM, 2, true],
  [DOUBLES, 4, false],
] as const) {
  it(eventType + ' repeated walkover at ' + position + ' keeps the score absent without reporting a new result', () => {
    const singles = eventType === SINGLES;
    const lines = eventType === TEAM;
    const { put, score } = start({
      eventType,
      drawType: eventType === DOUBLES ? DOUBLE_ELIMINATION : SINGLE_ELIMINATION,
      drawSize: singles ? 4 : 8,
      byes: lines ? [2] : [],
      keep: (n) => n % 2 === (singles ? 0 : 1),
      lines,
    });
    const id = main(1, position);
    const receiver = main(2);
    if (eventType === DOUBLES) score(id, 2);
    else put(id, { ...played(lines ? 2 : 1, '6-1 2-0'), matchUpStatus: RETIRED }, lines ? propagate : {});
    const result = { matchUpStatus: WALKOVER, winningSide: singles ? 2 : 1 };
    const flags = { ...(singles && propagate), ...(lines && change) };
    put(id, result, flags);
    expect(stored(id)).not.toHaveProperty('score');
    const before = structuredClone(stored(receiver).sides);
    const call = put(id, result, { ...flags, ...(allowChangePropagation && change) });
    expect(stored(id)).not.toHaveProperty('score');
    if (lines) expect(stored(receiver).sides).not.toStrictEqual(before);
    expect(modified(call.notices)).toEqual(lines ? [id, receiver] : [id]);
    expect(call.notices.map((n) => n.split(' ')[0])).toEqual([
      MODIFY_DRAW_DEFINITION,
      MODIFY_MATCHUP,
      ...(lines ? [MODIFY_MATCHUP] : []),
    ]);
  });
}

it('notifies the consolation assignment when the losing seat loses its automatic bye', () => {
  const profile = { drawType: FIRST_MATCH_LOSER_CONSOLATION, eventType: TEAM, byes: [2] };
  function play(remove: boolean) {
    const { put, score } = start(profile);
    put(main(1, 4), { matchUpStatus: WALKOVER, winningSide: 1 }, propagate);
    score(main(1, 3), 2);
    if (remove) {
      const target = at('Consolation', 2, 2);
      score(main(2, 2), 2);
      expect(stored(target.matchUpId).matchUpStatus).toBe(BYE);
      const call = put(main(2, 2), { matchUpStatus: TO_BE_PLAYED, winningSide: undefined, score: blank });
      const notices = call.notices.filter((n) => n.startsWith(MODIFY_POSITION_ASSIGNMENTS + ' '));
      expect(notices).toHaveLength(1);
      expect(JSON.parse(notices[0].slice(MODIFY_POSITION_ASSIGNMENTS.length + 1)).structureId).toBe(target.structureId);
    }
    return read();
  }
  expect(play(true)).toStrictEqual(play(false));
});

for (const left of [true, false]) {
  it(
    'protects the score when the ' + (left ? 'left' : 'right') + ' feeder changes from a double exit to a played win',
    () => {
      function play(repair: boolean) {
        const { put, score } = start({
          drawType: LUCKY_DRAW,
          drawSize: 11,
          byes: [12],
          doubleExitPropagateBye: false,
          keep: (n) => (left ? n === 3 : n % 2 === 0),
        });
        const feeder = main(1, left ? 3 : 2);
        const other = main(1, left ? 4 : 1);
        const target = main(2, left ? 2 : 1);
        const outcome = played(left ? 2 : 1, left ? '7-5 7-5' : '6-1 6-1');
        const flags = left ? {} : change;
        if (repair && left) put(feeder, both, propagate);
        score(other, 2);
        if (repair) {
          if (!left) put(feeder, both);
          score(target, left ? 2 : 1);
          expect(stored(target).matchUpStatus).toBe(COMPLETED);
          const prepared = structuredClone(storedRecord());
          const call = playCall({ prepared, params: { drawId, matchUpId: feeder, outcome, ...flags } });
          expect(call.result.error).toStrictEqual(CANNOT_CHANGE_OUTCOME);
          expect(call.result.context?.blockingMatchUpId).toBe(target);
          expect(storedRecord()).toStrictEqual(prepared);
          expect(call.notices).toStrictEqual([]);
          put(target, clear);
        }
        put(feeder, outcome, flags);
        const before = read();
        score(target, left ? 2 : 1);
        return [before, read()];
      }
      expect(play(true)).toStrictEqual(play(false));
    },
  );
}
