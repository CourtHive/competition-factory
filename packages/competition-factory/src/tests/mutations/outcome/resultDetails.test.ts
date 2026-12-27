import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, expect, it, vi } from 'vitest';
import { snapshot, stored } from './clearRecord';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import {
  CARRIED,
  findTarget,
  won,
  R1,
  OCCUPIED_FINAL_RELAY_CAPTURES,
} from '@Tests/testHarness/outcome/directionFixtures';

// constants and types
import { START_TIME, STOP_TIME, RESUME_TIME, END_TIME } from '@Constants/timeItemConstants';
import { WALKOVER, NOT_PLAYED, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { Step } from '@Tests/testHarness/outcome/directionFixtures';
import { SINGLES, DOUBLES } from '@Constants/eventConstants';

const drawId = 'd';
const instant = '2026-10-25T00:01:00.000Z';
function check(matchUpId: string, params: Record<string, unknown>) {
  const prepared = structuredClone(storedRecord());
  const record = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
  const call = playCall({ prepared, params: { drawId, matchUpId, ...params } });
  expect(call.result.success, JSON.stringify(call.result)).toBe(true);
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  expect(record).not.toHaveBeenCalled();
  expect(old).not.toHaveBeenCalled();
  return call.result;
}
afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});
const relay = OCCUPIED_FINAL_RELAY_CAPTURES.find(([label]) =>
  label.endsWith('WALKOVER/DOUBLE_WALKOVER/DOUBLE_WALKOVER/winner1'),
)![1];

const playTimes = { startTime: '10:00', stopTime: '10:20', resumeTime: '10:30', endTime: '11:30' };
const details = [
  { notes: 'Completed on court two' },
  { matchUpFormat: 'SET1-S:6/TB7' },
  { schedule: { scheduledDate: '2026-10-25' } },
  { schedule: playTimes },
];

it.each(details)('keeps %j on the result when it settles an award', (params) => {
  setClock(instant);
  mocks.generateTournamentRecord({
    drawProfiles: [{ ...relay.drawProfile, drawId }],
    nonRandom: relay.nonRandom,
    setState: true,
  });
  const enter = ({ target, outcome, params }: Step) => {
    const result = engine.setMatchUpStatus({ drawId, matchUpId: findTarget(target), outcome, ...params });
    expect(result.success, JSON.stringify(result)).toBe(true);
  };
  const setup = relay.setup!.slice(0, -1);
  const other = setup[3];
  setup.filter((step) => step !== other).forEach(enter);
  const open = structuredClone(storedRecord());
  const matchUpId = findTarget(relay.steps[0].target);
  const final = findTarget({ roundNumber: 3, roundPosition: 1, structureName: 'Main' });
  const request = { outcome: relay.steps[0].outcome, ...CARRIED, ...params };
  const answer = check(matchUpId, request);
  enter(other);
  expect(stored(final)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1 });
  for (const key of ['notes', 'matchUpFormat']) expect(Object.hasOwn(stored(final), key)).toBe(false);
  const standing = snapshot().record;
  engine.setState(structuredClone(open), false);
  enter(other);
  const waiting = structuredClone(storedRecord());
  expect(check(matchUpId, request)).toStrictEqual(answer);
  expect(snapshot().record).toStrictEqual(standing);
  engine.setState(waiting, false);
  enter(relay.setup!.at(-1)!);
  expect(check(matchUpId, request)).toStrictEqual(answer);
  expect(snapshot().record).toStrictEqual(standing);
});

it.each([SINGLES, DOUBLES])('%s keeps play times in order before stamping a scored result', (eventType) => {
  setClock(instant);
  mocks.generateTournamentRecord({ drawProfiles: [{ drawId, drawSize: 8, eventType }], nonRandom: 1, setState: true });
  const matchUpId = findTarget(R1(1));
  expect(check(matchUpId, { outcome: won(1), schedule: playTimes })).toStrictEqual({ success: true, context: {} });
  const source = stored(matchUpId);
  expect(source.schedule?.scoredTime).toEqual(instant);
  expect(source.timeItems).toStrictEqual(
    [START_TIME, STOP_TIME, RESUME_TIME, END_TIME].map((itemType, i) => ({
      itemType,
      itemValue: Object.values(playTimes)[i],
      createdAt: instant,
    })),
  );
});

it.each([SINGLES, DOUBLES])('%s can mark an unplayed result and restore its open state', (eventType) => {
  setClock(instant);
  mocks.generateTournamentRecord({ drawProfiles: [{ drawId, drawSize: 8, eventType }], nonRandom: 1, setState: true });
  const matchUpId = findTarget(R1(1));
  const original = snapshot().record.events?.[0].drawDefinitions?.[0].structures;
  check(matchUpId, { outcome: { matchUpStatus: NOT_PLAYED } });
  expect(stored(matchUpId).matchUpStatus).toBe(NOT_PLAYED);
  check(matchUpId, { outcome: { matchUpStatus: TO_BE_PLAYED } });
  expect(snapshot().record.events?.[0].drawDefinitions?.[0].structures).toStrictEqual(original);
});
