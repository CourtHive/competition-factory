import { unadvancedDoubleExit } from '@Mutate/matchUps/outcome/plan/unadvancedDoubleExit';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { heldClaimInput } from '@Tests/testHarness/outcome/heldByeClaimControls';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { defined } from '@Tests/helpers/defined';
import { snapshot, stored } from './clearRecord';
import { afterEach, expect, it } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { DOUBLE_WALKOVER } from '@Constants/matchUpStatusConstants';
import { LUCKY_DRAW } from '@Constants/drawDefinitionConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  setClock();
  engine.reset();
});

it('distinguishes an unused winner link from a placement that must be withdrawn', () => {
  const drawId = 'held';
  setClock('2026-10-25T00:01:00.000Z');
  expect(
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawSize: 8, drawType: LUCKY_DRAW }],
      nonRandom: 1,
      setState: true,
    }).success,
  ).toBe(true);
  const first = defined(
    engine
      .allDrawMatchUps({ drawId, inContext: true })
      .matchUps?.find((m) => m.roundNumber === 1 && m.roundPosition === 1),
  );
  const matchUpId = first.matchUpId;
  const start = structuredClone(storedRecord());
  const params = { matchUpId, drawId, outcome: { winningSide: 1 } };
  const fresh = playCall({ prepared: start, params });
  const standing = snapshot().record;
  const exit = playCall({
    prepared: start,
    params: { drawId, matchUpId, outcome: { matchUpStatus: DOUBLE_WALKOVER } },
  });
  expect(exit.result).toStrictEqual({ success: true });
  assertResultNotices({ ...exit, recordBefore: JSON.stringify(start) });
  expect(stored(matchUpId)).not.toHaveProperty('score');
  const prepared = structuredClone(storedRecord());
  const input = heldClaimInput({ prepared, params });
  expect(input.route).toBe('winner');
  expect(unadvancedDoubleExit(input.view)).toBe(true);
  const target = defined(input.view.targets.winnerMatchUpId);
  expect(stored(target).drawPositions ?? []).toEqual([]);
  const replacement = playCall({ prepared, params });
  expect(replacement.result).toStrictEqual(fresh.result);
  assertResultNotices({ ...replacement, recordBefore: JSON.stringify(prepared) });
  expect(snapshot().record).toStrictEqual(standing);
  const swap = heldClaimInput({ prepared: storedRecord(), params: { ...params, outcome: { winningSide: 2 } } });
  expect(unadvancedDoubleExit(swap.view)).toBe(false);
  expect(stored(target).drawPositions).toEqual([1]);
});
