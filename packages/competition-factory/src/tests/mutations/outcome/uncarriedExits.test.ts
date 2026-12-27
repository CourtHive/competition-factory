import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import { findTarget } from '@Tests/testHarness/outcome/directionFixtures';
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

// constants and types
import { PLAYOFF, FEED_IN_CHAMPIONSHIP_TO_QF } from '@Constants/drawDefinitionConstants';
import { CANNOT_CHANGE_OUTCOME } from '@Constants/errorConditionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import {
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  TO_BE_PLAYED,
  DEFAULTED,
  WALKOVER,
  RETIRED,
} from '@Constants/matchUpStatusConstants';

const drawId = 'd';
const exit = { matchUpStatus: DOUBLE_WALKOVER } as const;
const walk = { matchUpStatus: WALKOVER, winningSide: 1 } as const;
const clear: MatchUpOutcome = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true };

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

function open(
  drawType: typeof PLAYOFF | typeof FEED_IN_CHAMPIONSHIP_TO_QF,
  doubleExitPropagateBye: boolean,
  drawSize = 8,
  participantsCount = drawSize,
) {
  setClock('2026-10-25T00:01:00.000Z');
  const drawProfiles = [{ drawId, drawSize, drawType, participantsCount }];
  expect(mocks.generateTournamentRecord({ drawProfiles, setState: true, nonRandom: 1 }).success).toBe(true);
  const start = structuredClone(storedRecord());
  const structureName = start.events![0].drawDefinitions![0].structures![0].structureName;
  const at = (roundPosition: number, roundNumber = 1, structure = structureName) =>
    findTarget({ roundNumber, roundPosition, structureName: structure });
  function enter(
    matchUpId: string,
    outcome: MatchUpOutcome,
    propagateExitStatus: boolean | null = true,
    propagateRetirementAsExit?: boolean,
  ) {
    const prepared = structuredClone(storedRecord());
    const rec = vi.spyOn(recording, 'recordWholeCall').mockClear();
    const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
    const policyDefinitions = { progression: { doubleExitPropagateBye } };
    const call = playCall({
      prepared,
      params: {
        drawId,
        matchUpId,
        policyDefinitions,
        propagateRetirementAsExit,
        propagateExitStatus: propagateExitStatus ?? undefined,
        outcome,
      },
    });
    expect(call.result.success, JSON.stringify(call.result)).toBe(true);
    assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
    expect(drawInvariants(storedRecord())).toEqual([]);
    expect.soft(rec.mock.calls).toHaveLength(0);
    expect.soft(old.mock.calls).toHaveLength(0);
    return { result: call.result, record: snapshot().record };
  }
  return { at, enter, reset: () => expect(engine.setState(structuredClone(start)).success).toBe(true) };
}
const won = { winningSide: 1 } as const;
const scored = mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 }).outcome;
const defaulted = { matchUpStatus: DEFAULTED, winningSide: 1 } as const;
const retired = { matchUpStatus: RETIRED, winningSide: 1 } as const;
const bothDefaulted = { matchUpStatus: DOUBLE_DEFAULT } as const;

it.each([
  ['a win', won, false, true, exit, false],
  ['a win without a carry flag', won, null, false, bothDefaulted, false],
  ['a scored win', scored, true, true, exit, false],
  ['the same walkover', walk, false, false, exit, false],
  ['a default', defaulted, false, true, bothDefaulted, false],
  ['a retirement under the carry policy', retired, false, false, exit, true],
  ['a retirement without that policy', retired, false, true, exit, false],
] as [string, MatchUpOutcome, boolean | null, boolean, MatchUpOutcome, boolean][])(
  'withdraws the carried loss on %s and keeps the entered double exit',
  (_, outcome, carry, bye, later, retirement) => {
    const { at, enter, reset } = open(PLAYOFF, bye);
    const source = at(4);
    const opponent = at(3);
    const next = at(2, 2);
    const loss = at(2, 1, '5-8');
    enter(source, walk);
    enter(opponent, won);
    enter(next, later);
    const held = structuredClone(stored(next));
    expect(stored(loss)).toMatchObject({ matchUpStatus: WALKOVER });
    const changed = enter(source, outcome, carry, retirement);
    expect(stored(next)).toStrictEqual(held);
    expect(stored(loss)).toMatchObject({ matchUpStatus: TO_BE_PLAYED });
    expect(stored(loss)).not.toHaveProperty('sideExitProvenance');
    expect(stored(loss)).not.toHaveProperty('score');
    reset();
    const fresh = enter(source, outcome, carry, retirement);
    enter(opponent, won);
    const standing = enter(next, later);
    expect(fresh.result).toStrictEqual({ success: true, context: {} });
    expect(changed.result).toStrictEqual({ success: true });
    expect(changed.record).toStrictEqual(standing.record);
  },
);

it('holds the losing path until its entered result is cleared', () => {
  const { at, enter, reset } = open(PLAYOFF, true);
  const source = at(4);
  const final = at(1, 2, '5-8');
  const prepare = (outcome: MatchUpOutcome) => {
    enter(at(1), won);
    enter(at(2), won);
    enter(at(1, 1, '5-8'), won);
    enter(at(3), won);
    enter(source, outcome);
    return enter(at(2, 2), exit);
  };
  const standing = prepare(won);
  reset();
  const carried = prepare(walk);
  enter(final, exit);
  const prepared = structuredClone(storedRecord());
  const rec = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
  const call = playCall({ prepared, params: { drawId, matchUpId: source, outcome: won, propagateExitStatus: false } });
  expect(call.result.error).toStrictEqual(CANNOT_CHANGE_OUTCOME);
  expect(storedRecord()).toStrictEqual(prepared);
  expect(call.notices).toStrictEqual([]);
  expect(rec).not.toHaveBeenCalled();
  expect(old).not.toHaveBeenCalled();
  expect(enter(final, clear).record).toStrictEqual(carried.record);
  expect(enter(source, won, false).record).toStrictEqual(standing.record);
});
