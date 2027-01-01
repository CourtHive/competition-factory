import { at, drawId, enter, generateTeams, lines, played, standing, win } from './ruleExamples/standingDraw';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { captureReturn } from '@Tests/testHarness/outcome/returnParity';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { setSubscriptions } from '@Global/state/globalState';
import { createSeededRandom } from '@Tools/prng';
import { afterEach, expect, it, vi } from 'vitest';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import { snapshot, stored } from './clearRecord';

// constants
import {
  ABANDONED,
  CANCELLED,
  COMPLETED,
  DEAD_RUBBER,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  RETIRED,
} from '@Constants/matchUpStatusConstants';
import { COMPASS, FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

const qualifying = {
  participantsCount: 6,
  drawSize: 8,
  qualifyingProfiles: [
    { roundTarget: 1, structureProfiles: [{ stageSequence: 1, drawSize: 4, qualifyingPositions: 2 }] },
  ],
};
const winner = { matchUpStatus: COMPLETED, winningSide: 1 };
const score = {
  sets: [{ setNumber: 1, side1Score: 3, side2Score: 1 }],
  scoreStringSide1: '3-1',
  scoreStringSide2: '1-3',
};

function start(place: string, count: number, lineStatus?: string) {
  setClock('2026-10-25T00:00:00.000Z');
  vi.spyOn(Math, 'random').mockImplementation(createSeededRandom(21));
  const drawType = place === 'Main' ? FIRST_MATCH_LOSER_CONSOLATION : COMPASS;
  generateTeams(place === 'Qualifying' ? qualifying : { drawType });
  const team = at(place, 1, place === 'Main' ? 1 : 2);
  for (const line of lines(team).slice(0, count)) enter(line, played(2, '6-1 6-2'));
  if (lineStatus) enter(lines(team)[0], { matchUpStatus: lineStatus });
  return team;
}

it.each([
  { place: 'Qualifying', count: 0, hand: winner },
  { place: 'Qualifying', count: 0, hand: { ...winner, score } },
  { place: 'Qualifying', count: 1, hand: { matchUpStatus: RETIRED, winningSide: 2 } },
  { place: 'Qualifying', count: 0, hand: winner, lineStatus: ABANDONED },
  { place: 'Qualifying', count: 0, hand: winner, lineStatus: CANCELLED },
  { place: 'Qualifying', count: 0, hand: winner, lineStatus: DEAD_RUBBER },
  { place: 'Qualifying', count: 0, hand: { matchUpStatus: DOUBLE_DEFAULT } },
  ...[DOUBLE_WALKOVER, ABANDONED, CANCELLED, DEAD_RUBBER].map((lineStatus) => ({
    place: 'Main',
    count: 0,
    hand: winner,
    lineStatus,
  })),
  { place: 'East', count: 2, hand: winner },
  { place: 'East', count: 2, hand: { matchUpStatus: DOUBLE_DEFAULT } },
  { place: 'East', count: 2, hand: { matchUpStatus: DOUBLE_WALKOVER } },
])('one enable restores $place after $hand ($count line wins, case %#)', ({ place, count, hand, lineStatus }) => {
  const fresh = start(place, count, lineStatus);
  if (place === 'Main') win(at(place, 1, 2), 1);
  const goal = standing();
  const expected = structuredClone(stored(fresh.matchUpId));
  const team = start(place, count, lineStatus);
  const { matchUpId } = team;
  enter(team, hand, { disableAutoCalc: true });
  if (place === 'Main') win(at(place, 1, 2), 1);
  expect(stored(matchUpId).disableAutoCalc).toBe(true);
  const prepared = structuredClone(storedRecord());
  const write = vi.spyOn(writer, 'setMatchUpState');
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  const result = engine.enableTieAutoCalc({ drawId, matchUpId });
  expect(result.success).toBe(true);
  const enabled = stored(matchUpId);
  expect.soft(enabled).not.toHaveProperty('disableAutoCalc');
  expect.soft(enabled).not.toHaveProperty('_disableAutoCalc');
  expect.soft(Object.hasOwn(enabled, 'winningSide')).toBe(Object.hasOwn(expected, 'winningSide'));
  expect.soft(Object.hasOwn(enabled, 'score')).toBe(Object.hasOwn(expected, 'score'));
  expect.soft(enabled.sideExitProvenance).toStrictEqual(expected.sideExitProvenance);
  expect.soft(standing()).toStrictEqual(goal);
  const first = snapshot().record;
  const repeat = engine.enableTieAutoCalc({ drawId, matchUpId });
  expect(repeat.success).toBe(true);
  if (place === 'Main') {
    expect(result).toMatchObject({ stack: ['setMatchUpStatus'] });
    expect(repeat).toMatchObject({ stack: ['setMatchUpStatus'] });
  }
  expect.soft(snapshot().record).toStrictEqual(first);
  expect.soft(standing()).toStrictEqual(goal);

  const direct = playCall({ prepared, params: { drawId, matchUpId, enableAutoCalc: true } });
  expect({ result: direct.result, arrayStack: direct.arrayStack }).toStrictEqual(captureReturn(result));
  assertResultNotices({ ...direct, recordBefore: JSON.stringify(prepared) });
  expect(recorder).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
});
