import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants
import { DEFAULTED, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';

afterEach(() => {
  vi.restoreAllMocks();
  engine.reset();
});

const drawId = 'pending-score';

function pending(drawType: string) {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType, drawSize: 16, participantsCount: 16 }],
    nonRandom: 11,
    setState: true,
  });
  const draw = storedRecord().events![0].drawDefinitions![0];
  const matchUps = draw.structures!.flatMap((s) => matchUpsOf(s) ?? []);
  const source = matchUps.find(
    (m) =>
      m.roundNumber === 1 &&
      m.drawPositions?.filter(Boolean).length === 2 &&
      m.winnerMatchUpId &&
      m.matchUpStatus === TO_BE_PLAYED,
  )!;
  expect(engine.setMatchUpStatus({ drawId, matchUpId: source.matchUpId, outcome: { winningSide: 1 } }).success).toBe(
    true,
  );
  const target = matchUps.find((m) => m.matchUpId === source.winnerMatchUpId)!;
  expect(target.matchUpStatus).toBe(TO_BE_PLAYED);
  expect(target).not.toHaveProperty('score');
  const sides = engine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps!.find((m) => m.matchUpId === target.matchUpId)!.sides!;
  expect(sides.filter((side) => side.participantId)).toHaveLength(1);
  const winningSide: 1 | 2 = sides[0].participantId ? 2 : 1;
  return { target, winningSide };
}

it.each([true, false, undefined])(
  'omits empty strings from a pending default with propagation %s',
  (propagateExitStatus) => {
    const { target, winningSide } = pending(SINGLE_ELIMINATION);
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    const score = { scoreStringSide1: '', scoreStringSide2: '' };
    const outcome = { matchUpStatus: DEFAULTED, winningSide, score };
    expect(engine.setMatchUpStatus({ drawId, matchUpId: target.matchUpId, outcome, propagateExitStatus }).success).toBe(
      true,
    );
    expect(target.matchUpStatus).toBe(DEFAULTED);
    expect(target).not.toHaveProperty('winningSide');
    expect(target).not.toHaveProperty('score');
    expect(recorder).not.toHaveBeenCalled();
  },
);
