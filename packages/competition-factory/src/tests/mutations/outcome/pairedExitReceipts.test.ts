import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { findTarget } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { clear, frozenInstant, snapshot, stored } from './clearRecord';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { BYE, DOUBLE_DEFAULT, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { FEED_IN_CHAMPIONSHIP_TO_SF } from '@Constants/drawDefinitionConstants';
import { DOUBLES, SINGLES } from '@Constants/eventConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  setClock();
  engine.reset();
});

const drawId = 'd';

function enter(matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus?: boolean) {
  const prepared = structuredClone(storedRecord());
  const policyDefinitions = { progression: { doubleExitPropagateBye: true } };
  const params = { drawId, matchUpId, outcome, policyDefinitions, propagateExitStatus };
  const played = playCall({ prepared, params });
  expect(played.result.success).toBe(true);
  assertResultNotices({ ...played, recordBefore: JSON.stringify(prepared) });
  return played.result;
}

it.each([SINGLES, DOUBLES])(
  'a standing BYE and a double exit keep both winner receipts in either order in %s',
  (eventType) => {
    setClock(frozenInstant);
    mocks.generateTournamentRecord({
      drawProfiles: [{ eventType, drawId, drawType: FEED_IN_CHAMPIONSHIP_TO_SF, drawSize: 8, participantsCount: 5 }],
      nonRandom: 9503956,
      setState: true,
    });
    const at = (structureName: string, roundNumber: number, roundPosition: number) =>
      findTarget({ structureName, roundNumber, roundPosition });
    const source = at('Consolation', 2, 1);
    const bye = at('Consolation', 2, 2);
    const final = at('Consolation', 3, 1);
    const arrival = at('Main', 2, 1);
    const arrive = () => enter(arrival, { winningSide: 1 }, true);
    const exit = () => enter(source, { matchUpStatus: DOUBLE_WALKOVER });
    const change = () => enter(source, { matchUpStatus: DOUBLE_DEFAULT }, false);
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    enter(at('Main', 2, 2), { winningSide: 2 }, true);
    enter(at('Main', 1, 2), { matchUpStatus: WALKOVER, winningSide: 1 }, false);
    const base = structuredClone(storedRecord());
    const restore = () => expect(engine.setState(structuredClone(base), false).success).toBe(true);

    const arrivalResult = arrive();
    const standing = snapshot().record;
    const first = exit();
    const walked = snapshot().record;
    restore();
    arrive();
    const second = change();
    const defaulted = snapshot().record;
    const receipts = Object.values(stored(final).sideExitProvenance ?? {});
    expect(receipts).toHaveLength(2);
    expect(receipts).toContainEqual(
      expect.objectContaining({ sourceMatchUpId: bye, previousMatchUpStatus: BYE, matchUpStatus: BYE }),
    );

    restore();
    expect(exit()).toStrictEqual(first);
    expect(arrive()).toStrictEqual(arrivalResult);
    expect(snapshot().record).toStrictEqual(walked);
    expect(change()).toStrictEqual(second);
    expect(snapshot().record).toStrictEqual(defaulted);
    enter(source, { ...clear, matchUpStatus: TO_BE_PLAYED });
    expect(snapshot().record).toStrictEqual(standing);
    // Older records can lack the BYE mark even after that position won.
    restore();
    exit();
    arrive();
    const marks = stored(final).sideExitProvenance!;
    const key = Object.keys(marks).find((id) => marks[id].sourceMatchUpId === bye)!;
    delete marks[key];
    expect(change()).toStrictEqual(second);
    expect(snapshot().record).toStrictEqual(defaulted);
    expect(recorder.mock.calls).toHaveLength(0);
  },
);
