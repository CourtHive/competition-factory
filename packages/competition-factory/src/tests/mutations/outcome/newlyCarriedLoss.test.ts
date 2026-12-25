import { CARRIED, findTarget, MAIN, play, R1, standaloneBase } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { frozenInstant, snapshot, stored } from './clearRecord';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, expect, it, vi } from 'vitest';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { BYE, DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { DOUBLES, SINGLES } from '@Constants/eventConstants';
import { COMPASS } from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

afterEach(() => {
  setClock();
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  engine.reset();
});

function compare(matchUpId: string, outcome: MatchUpOutcome) {
  setClock(frozenInstant);
  const initial = structuredClone(storedRecord());
  function enter(result: MatchUpOutcome) {
    const answer = engine.setMatchUpStatus({ drawId: 'd', matchUpId, outcome: result, ...CARRIED });
    expect(answer.error).toBeUndefined();
    expect(answer.success).toBe(true);
  }
  enter(outcome);
  const fresh = snapshot().record;

  expect(engine.setState(initial, false).success).toBe(true);
  enter({ winningSide: outcome.winningSide });
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  enter(outcome);
  expect(recorder).not.toHaveBeenCalled();
  expect(snapshot().record).toStrictEqual(fresh);
}

it.each([SINGLES, DOUBLES])(
  'carries a %s walkover across the loser link and settles the waiting walkover beyond it',
  (eventType) => {
    play({
      ...standaloneBase,
      drawProfile: { ...standaloneBase.drawProfile, eventType },
      setup: [
        { target: MAIN(1, 2), outcome: { matchUpStatus: DOUBLE_DEFAULT }, params: CARRIED },
        { target: MAIN(1, 5), outcome: { winningSide: 2 }, params: CARRIED },
        { target: MAIN(1, 7), outcome: { matchUpStatus: DOUBLE_WALKOVER }, params: CARRIED },
        { target: MAIN(2, 3), outcome: { matchUpStatus: WALKOVER, winningSide: 1 }, params: CARRIED },
        { target: MAIN(3, 2), outcome: { winningSide: 1 }, params: CARRIED },
      ],
      steps: [],
    });
    compare(findTarget(MAIN(2, 2)), { matchUpStatus: WALKOVER, winningSide: 2 });
    const onward = findTarget({ structureName: 'Consolation', roundNumber: 3, roundPosition: 2 });
    expect(stored(onward)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1, drawPositions: [11, 13] });
  },
);

it('records the West default on the South BYE without moving either player', () => {
  const retirement = {
    matchUpStatus: RETIRED,
    winningSide: 1,
    score: { sets: [{ side1Score: 6, side2Score: 3 }], scoreStringSide1: '6-3', scoreStringSide2: '3-6' },
  };
  play({
    drawProfile: { drawType: COMPASS, drawSize: 8, participantsCount: 7 },
    nonRandom: 20058576,
    setup: [
      { target: R1(4, 'East'), outcome: { winningSide: 1 }, params: CARRIED },
      { target: R1(3, 'East'), outcome: { winningSide: 1 }, params: CARRIED },
      { target: R1(2, 'East'), outcome: retirement, params: CARRIED },
      { target: { structureName: 'East', roundNumber: 2, roundPosition: 1 }, outcome: retirement, params: CARRIED },
    ],
    steps: [],
  });
  const west = findTarget(R1(2, 'West'));
  compare(west, { matchUpStatus: DEFAULTED, winningSide: 1 });
  const south = stored(findTarget(R1(1, 'South')));
  expect(south.matchUpStatus).toBe(BYE);
  expect(Object.values(south.sideExitProvenance ?? {})).toContainEqual({
    sourceMatchUpId: west,
    matchUpStatus: DEFAULTED,
    previousMatchUpStatus: DEFAULTED,
  });
});
