import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { playCall, prepareCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { setSubscriptions } from '@Global/state/globalState';

import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { expectReturnParity } from '@Tests/testHarness/outcome/returnParity';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { afterEach, expect, it, vi } from 'vitest';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { setClock } from '@Tools/clock';

// constants and types
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { DEFAULTED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { HydratedMatchUp } from '@Types/hydrated';

afterEach(() => {
  vi.restoreAllMocks();

  setSubscriptions({ subscriptions: {} });
  setClock();
});

function converged(status: typeof WALKOVER | typeof DEFAULTED) {
  return prepareCall(() => {
    const drawId = 'd';
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType: DOUBLE_ELIMINATION, drawSize: 8, drawId }],
      setState: true,
      nonRandom: 1,
    });
    const matches = (): HydratedMatchUp[] => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
    const main = matches().filter((m) => m.structureName === 'Main' && m.roundNumber === 1);
    const source = main[0];
    const other = main.find((m) => m.matchUpId !== source.matchUpId && m.loserMatchUpId === source.loserMatchUpId);
    expect(other).toBeDefined();
    const params = {
      drawId,
      matchUpId: source.matchUpId,
      outcome: { winningSide: 1, matchUpStatus: status },
      propagateExitStatus: true,
    };
    expect(tournamentEngine.setMatchUpStatus(params).success).toBe(true);
    expect(tournamentEngine.setMatchUpStatus({ ...params, matchUpId: other!.matchUpId }).success).toBe(true);
    const landing = matches().find((m) => m.matchUpId === source.loserMatchUpId);
    expect(
      Object.values(landing?.sideExitProvenance ?? {})
        .map((entry) => entry.sourceMatchUpId)
        .sort(),
    ).toEqual([source.matchUpId, other!.matchUpId].sort());
    return params;
  });
}

it.each([WALKOVER, DEFAULTED] as const)(
  're-entering %s preserves the two origins of a backdraw convergence',
  (status) => {
    const call = converged(status);
    const recorder = vi.spyOn(recording, 'recordWholeCall').mockReturnValue(undefined);
    const writer = vi.spyOn(stateWriter, 'setMatchUpState');
    const reference = playCall(call);
    expect(reference.result.success).toBe(true);
    {
      writer.mockClear();
      const actual = playCall(call);
      expect(writer).not.toHaveBeenCalled();
      expectReturnParity(actual, reference);
      expect(actual.record).toBe(reference.record);
      expect(actual.graph).toEqual(reference.graph);
      expect(actual.notices).toEqual(reference.notices);
    }
    expect(recorder).not.toHaveBeenCalled();
  },
);

it('a repeated winner restores the label of its own carried exit', () => {
  const call = converged(WALKOVER);
  const matches = call.prepared.events![0].drawDefinitions![0].structures!.flatMap(
    (structure) => matchUpsOf(structure) ?? [],
  );
  const entries = matches.flatMap((matchUp) => Object.values(matchUp.sideExitProvenance ?? {}));
  const origin = entries.find(
    (entry) => entry.sourceMatchUpId === call.params.matchUpId && entry.matchUpStatus === WALKOVER,
  );
  expect(origin).toBeDefined();
  const reference = playCall(call);
  expect(reference.result.success).toBe(true);
  const standing = structuredClone(storedRecord());
  const landing = matches.find((match) => Object.values(match.sideExitProvenance ?? {}).includes(origin!))!;
  origin!.matchUpStatus = DEFAULTED;
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  const writer = vi.spyOn(stateWriter, 'setMatchUpState');
  const actual = playCall(call);
  expect(actual.result.success).toBe(true);
  expect(recorder).not.toHaveBeenCalled();
  expect(writer).not.toHaveBeenCalled();
  expectReturnParity(actual, reference);
  // Only the corrected receipt and its containing structure need a new stamp.
  const actualRecord = structuredClone(storedRecord());
  const structure = actualRecord.events![0].drawDefinitions![0].structures!.find((s) =>
    matchUpsOf(s)?.some((m) => m.matchUpId === landing.matchUpId),
  )!;
  const target = matchUpsOf(structure)!.find((m) => m.matchUpId === landing.matchUpId)!;
  const expected = standing.events![0].drawDefinitions![0].structures!.find(
    (s) => s.structureId === structure.structureId,
  )!;
  const previous = matchUpsOf(expected)!.find((m) => m.matchUpId === landing.matchUpId)!;
  expect(target.updatedAt).toBe('2026-10-25T00:01:00.000Z');
  expect(structure.updatedAt).toBe(target.updatedAt);
  delete previous.updatedAt;
  delete target.updatedAt;
  delete expected.updatedAt;
  delete structure.updatedAt;
  expect(actualRecord).toStrictEqual(standing);
  assertResultNotices({ ...actual, recordBefore: JSON.stringify(call.prepared) });
  expect(actual.notices.length).toBeGreaterThan(0);
});
