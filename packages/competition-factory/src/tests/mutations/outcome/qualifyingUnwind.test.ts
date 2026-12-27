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
import { DOUBLE_DEFAULT, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const drawId = 'd';
const at = (roundNumber: number, roundPosition = 1, structureName = 'Main') =>
  findTarget({ roundNumber, roundPosition, structureName });

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

function open(nonRandom = 4, participantsCount = 5, qualifyingPositions = 2) {
  setClock('2026-10-25T00:01:00.000Z');
  const qualifyingProfiles = [
    {
      structureProfiles: [
        {
          stageSequence: 1,
          drawSize: qualifyingPositions * 4,
          qualifyingPositions,
          participantsCount: qualifyingPositions * 4 - 1,
        },
      ],
    },
  ];
  const profile = { drawId, drawSize: 8, participantsCount, ...(qualifyingPositions && { qualifyingProfiles }) };
  expect(mocks.generateTournamentRecord({ drawProfiles: [profile], setState: true, nonRandom }).success).toBe(true);
  return structuredClone(storedRecord());
}

function enter(matchUpId: string, outcome: MatchUpOutcome, qualifierPlaced = false) {
  const prepared = structuredClone(storedRecord());
  const rec = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
  const policyDefinitions = {
    progression: { autoPlaceQualifiers: true, autoRemoveQualifiers: true, doubleExitPropagateBye: true },
  };
  const call = playCall({
    prepared,
    params: { drawId, matchUpId, outcome, policyDefinitions, propagateExitStatus: true },
  });
  expect
    .soft(call.result)
    .toStrictEqual(
      outcome.winningSide
        ? { success: true, context: {}, ...(qualifierPlaced && { qualifierPlaced }) }
        : { success: true },
    );
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  expect(drawInvariants(storedRecord())).toEqual([]);
  expect.soft(rec.mock.calls).toHaveLength(0);
  expect.soft(old.mock.calls).toHaveLength(0);
  return snapshot().record;
}

it.each([DOUBLE_DEFAULT, DOUBLE_WALKOVER] as const)(
  'clears %s beside a qualifier waiting past a bye',
  (matchUpStatus) => {
    open();
    const fresh = snapshot().record;
    const source = at(1, 2);
    const next = at(2);
    const final = at(3);
    expect(stored(next).drawPositions).toEqual([1]);
    enter(source, { matchUpStatus });
    expect(stored(next).winningSide).toBeUndefined();
    expect(stored(final).drawPositions).toEqual([1]);
    const restored = enter(source, { matchUpStatus: TO_BE_PLAYED });
    expect(stored(final).drawPositions ?? []).toEqual([]);
    for (const id of [source, next, final]) {
      expect(stored(id)).not.toHaveProperty('score');
      expect(stored(id)).not.toHaveProperty('sideExitProvenance');
    }
    expect(restored.events?.[0].drawDefinitions?.[0].structures).toStrictEqual(
      fresh.events?.[0].drawDefinitions?.[0].structures,
    );
  },
);

it('takes back a winner before reserving the other position', () => {
  const fresh = open();
  const source = at(1, 2);
  const exit: MatchUpOutcome = { matchUpStatus: DOUBLE_DEFAULT };
  const direct = enter(source, exit);
  engine.setState(fresh);
  enter(source, { winningSide: 1 });
  expect(enter(source, exit)).toStrictEqual(direct);
});

it('keeps the same winner in an awarded qualifying match when the score changes', () => {
  const fresh = open(21, 6);
  const source = at(1, 3, 'Qualifying');
  const paired = at(1, 4, 'Qualifying');
  const next = at(2, 2, 'Qualifying');
  const score = mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 }).outcome;
  const exit: MatchUpOutcome = { matchUpStatus: DOUBLE_WALKOVER };
  enter(source, score);
  const direct = enter(paired, exit);
  engine.setState(fresh);
  enter(source, { winningSide: 1 });
  enter(paired, exit);
  expect(stored(next).winningSide).toBe(1);
  expect(enter(source, score)).toStrictEqual(direct);
});

it('replaces the winner opposite a pending exit without moving a qualifying place', () => {
  open(1, 7, 1);
  const exit: MatchUpOutcome = { matchUpStatus: DOUBLE_WALKOVER };
  enter(at(1, 3), { winningSide: 1 });
  enter(at(1, 4), { winningSide: 2 });
  enter(at(1), exit);
  const source = at(2, 2);
  const before = structuredClone(storedRecord());
  const direct = enter(source, exit);
  expect(stored(at(3)).winningSide).toBeUndefined();
  engine.setState(before);
  enter(source, { winningSide: 1 });
  expect(enter(source, exit)).toStrictEqual(direct);
});

it.each([false, true])('keeps both origins on the second award, qualifier placed %s', (placed) => {
  if (placed) {
    open(1, 7, 1);
    enter(at(1, 2, 'Qualifying'), { winningSide: 1 });
    enter(at(2, 1, 'Qualifying'), { winningSide: 1 }, true);
  } else open(1, 8, 0);
  const exit: MatchUpOutcome = { matchUpStatus: DOUBLE_WALKOVER };
  enter(at(1), exit);
  enter(at(1, 2), exit);
  const before = structuredClone(storedRecord());
  const awardee = at(1, 4);
  const source = at(1, 3);
  enter(awardee, { winningSide: 1 });
  const direct = enter(source, exit);
  expect(stored(at(3))).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2, drawPositions: [7] });
  expect(Object.values(stored(at(3)).sideExitProvenance ?? {})).toEqual(
    expect.arrayContaining([
      { sourceMatchUpId: at(2), matchUpStatus: WALKOVER, previousMatchUpStatus: DOUBLE_WALKOVER },
      { sourceMatchUpId: at(2, 2), previousMatchUpStatus: WALKOVER },
    ]),
  );
  engine.setState(before);
  enter(source, exit);
  expect(enter(awardee, { winningSide: 1 })).toStrictEqual(direct);
});
