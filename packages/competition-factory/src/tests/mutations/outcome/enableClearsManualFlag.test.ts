import { at, drawId, enter, generateTeams, lines, played, standing } from './ruleExamples/standingDraw';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { captureReturn } from '@Tests/testHarness/outcome/returnParity';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { setSubscriptions } from '@Global/state/globalState';
import { createSeededRandom } from '@Tools/prng';
import { afterEach, expect, it, vi } from 'vitest';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import { stored } from './clearRecord';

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
import { COMPASS } from '@Constants/drawDefinitionConstants';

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
  generateTeams(place === 'Qualifying' ? qualifying : { drawType: COMPASS });
  const team = at(place, 1, 2);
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
  { place: 'East', count: 2, hand: winner },
  { place: 'East', count: 2, hand: { matchUpStatus: DOUBLE_DEFAULT } },
  { place: 'East', count: 2, hand: { matchUpStatus: DOUBLE_WALKOVER } },
])('one enable restores $place after $hand ($count line wins, case %#)', ({ place, count, hand, lineStatus }) => {
  const fresh = start(place, count, lineStatus);
  const goal = standing();
  const expected = structuredClone(stored(fresh.matchUpId));
  const team = start(place, count, lineStatus);
  const { matchUpId } = team;
  enter(team, hand, { disableAutoCalc: true });
  expect(stored(matchUpId).disableAutoCalc).toBe(true);
  const prepared = structuredClone(storedRecord());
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
  expect(engine.enableTieAutoCalc({ drawId, matchUpId }).success).toBe(true);
  expect.soft(standing()).toStrictEqual(goal);

  const direct = playCall({ prepared, params: { drawId, matchUpId, enableAutoCalc: true } });
  expect({ result: direct.result, arrayStack: direct.arrayStack }).toStrictEqual(captureReturn(result));
  assertResultNotices({ ...direct, recordBefore: JSON.stringify(prepared) });
  expect(recorder).not.toHaveBeenCalled();
});
