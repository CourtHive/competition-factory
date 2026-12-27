import { findTarget, MAIN } from '@Tests/testHarness/outcome/directionFixtures';
import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { clear, draw, frozenInstant, snapshot, stored } from './clearRecord';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { DOUBLE_DEFAULT, DOUBLE_WALKOVER, RETIRED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const drawId = 'd';

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  setClock();
});

function enter(matchUpId: string, outcome: MatchUpOutcome) {
  const answer = engine.setMatchUpStatus({
    drawId,
    matchUpId,
    outcome: structuredClone(outcome),
    propagateExitStatus: true,
  });
  expect(answer.error).toBeUndefined();
  expect(answer.success).toBe(true);
}

const consolationSeat = (source = draw()) =>
  defined(
    positionAssignmentsOf(source.structures?.find((s) => s.structureName === 'Consolation'))?.find(
      (a) => a.drawPosition === 1,
    ),
  );

it.each([TO_BE_PLAYED, DOUBLE_WALKOVER, DOUBLE_DEFAULT] as const)(
  'rebuilds the consolation seat after a first win becomes %s',
  (matchUpStatus) => {
    setClock(frozenInstant);
    expect(
      mocks.generateTournamentRecord({
        drawProfiles: [{ drawType: FIRST_MATCH_LOSER_CONSOLATION, drawId, drawSize: 8 }],
        nonRandom: 400101,
        setState: true,
      }).success,
    ).toBe(true);
    enter(findTarget(MAIN(1, 1)), { matchUpStatus: WALKOVER, winningSide: 2 });
    enter(findTarget(MAIN(1, 2)), { winningSide: 2 });
    const id = findTarget(MAIN(2, 1));
    const initial = structuredClone(storedRecord());
    const clearing = matchUpStatus === TO_BE_PLAYED;
    if (!clearing) enter(id, { matchUpStatus });
    const fresh = snapshot().record;
    if (!clearing) {
      // A first entry may leave an own undefined. A replacement must drop the previous participant key.
      const bye = consolationSeat(defined(fresh.events?.[0].drawDefinitions?.[0]));
      expect(bye.participantId).toBeUndefined();
      delete bye.participantId;
    }
    expect(engine.setState(initial, false).success).toBe(true);
    enter(
      id,
      matchUpStatus === DOUBLE_DEFAULT
        ? { winningSide: 1 }
        : {
            matchUpStatus: RETIRED,
            winningSide: 1,
            score: { sets: [{ side1Score: 6, side2Score: 3 }], scoreStringSide1: '6-3', scoreStringSide2: '3-6' },
          },
    );
    expect(consolationSeat().byeFromPropagation).toBe(true);
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    enter(id, clearing ? { ...clear, matchUpStatus } : { matchUpStatus });
    expect(recorder).not.toHaveBeenCalled();
    expect(Object.hasOwn(stored(id), 'score')).toBe(false);
    expect(consolationSeat().byeFromPropagation).toBe(clearing ? undefined : true);
    expect(snapshot().record).toStrictEqual(fresh);
  },
);

it('keeps an independent walkover awarded to the player who advances past the replacement BYE', () => {
  setClock(frozenInstant);
  const config = {
    drawSize: 8,
    participantsCount: 5,
    seed: 20470928,
    drawType: FIRST_MATCH_LOSER_CONSOLATION,
    propagateExitStatus: true,
  };
  expect(prepareDraw(config, drawId)).toBe(true);
  enter(findTarget(MAIN(1, 2)), { winningSide: 2 });
  const initial = structuredClone(storedRecord());
  const left = findTarget(MAIN(2, 1));
  const right = findTarget(MAIN(2, 2));
  const final = findTarget({ structureName: 'Consolation', roundNumber: 3, roundPosition: 1 });
  enter(right, { matchUpStatus: WALKOVER, winningSide: 2 });
  enter(left, { matchUpStatus: DOUBLE_DEFAULT });
  const fresh = snapshot().record;

  expect(engine.setState(initial, false).success).toBe(true);
  enter(left, { matchUpStatus: WALKOVER, winningSide: 1 });
  enter(right, { matchUpStatus: WALKOVER, winningSide: 2 });
  enter(left, { matchUpStatus: DOUBLE_DEFAULT });
  expect(stored(final)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
  expect(snapshot().record).toStrictEqual(fresh);
});

it.each([DOUBLE_DEFAULT, DOUBLE_WALKOVER] as const)(
  'relabels the last consolation match as %s in place',
  (matchUpStatus) => {
    setClock(frozenInstant);
    expect(
      mocks.generateTournamentRecord({
        drawProfiles: [{ drawType: FIRST_MATCH_LOSER_CONSOLATION, drawId, drawSize: 8 }],
        nonRandom: 20463468,
        setState: true,
      }).success,
    ).toBe(true);
    const consolation = (roundNumber: number, roundPosition: number) =>
      findTarget({ structureName: 'Consolation', roundNumber, roundPosition });
    for (const position of [1, 2, 3, 4]) enter(findTarget(MAIN(1, position)), { winningSide: 1 });
    for (const position of [1, 2]) enter(consolation(1, position), { winningSide: 1 });
    const id = consolation(3, 1);
    const initial = structuredClone(storedRecord());
    enter(id, { matchUpStatus });
    const fresh = snapshot().record;
    expect(engine.setState(initial, false).success).toBe(true);
    enter(id, { matchUpStatus: matchUpStatus === DOUBLE_DEFAULT ? DOUBLE_WALKOVER : DOUBLE_DEFAULT });
    const writer = vi.spyOn(recording, 'recordWholeCall');
    enter(id, { matchUpStatus });
    expect(writer).not.toHaveBeenCalled();
    expect(snapshot().record).toStrictEqual(fresh);
  },
);
