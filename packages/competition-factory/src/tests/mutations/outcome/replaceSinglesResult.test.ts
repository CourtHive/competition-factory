import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { frozenInstant, snapshot } from './clearRecord';
import { afterEach, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import {
  CARRIED,
  POLICY_OFF,
  findTarget,
  MAIN,
  play,
  standaloneBase,
} from '@Tests/testHarness/outcome/directionFixtures';

// constants and types
import { DEAD_RUBBER, DOUBLE_DEFAULT, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

afterEach(() => {
  setClock();
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  engine.reset();
});

it.each([DOUBLE_DEFAULT, DOUBLE_WALKOVER] as const)(
  'replaces a decided match with %s on both sides of the feed',
  (matchUpStatus) => {
    play({
      ...standaloneBase,
      setup: [
        { target: MAIN(1, 5), outcome: { winningSide: 2 }, params: CARRIED },
        { target: MAIN(2, 3), outcome: { matchUpStatus: DOUBLE_WALKOVER }, params: CARRIED },
      ],
      steps: [],
    });
    setClock(frozenInstant);
    const matchUpId = findTarget(MAIN(1, 7));
    const initial = structuredClone(storedRecord());
    function enter(outcome: MatchUpOutcome) {
      const result = engine.setMatchUpStatus({ drawId: 'd', matchUpId, outcome, ...CARRIED });
      expect(result.error).toBeUndefined();
      expect(result.success).toBe(true);
    }

    enter({ matchUpStatus });
    const fresh = snapshot().record;
    // A first placement can store an explicit undefined. A replacement must
    // remove the old participant key altogether, including on the replacement BYE.
    const consolation = fresh.events?.[0].drawDefinitions?.[0].structures?.find(
      (s) => s.structureName === 'Consolation',
    );
    const bye = defined(positionAssignmentsOf(consolation)?.find((a) => a.drawPosition === 3));
    expect(bye.byeFromPropagation).toBe(true);
    expect(bye.participantId).toBeUndefined();
    delete bye.participantId;
    expect(engine.setState(initial, false).success).toBe(true);
    enter({ winningSide: 1 });
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    enter({ matchUpStatus });
    expect(recorder).not.toHaveBeenCalled();
    expect(snapshot().record).toStrictEqual(fresh);
  },
);

it('keeps the Decider a dead rubber when the second double exit closes the Main final', () => {
  setClock(frozenInstant);
  const drawId = 'd';
  const config = { drawSize: 8, participantsCount: 4, seed: 20477784, drawType: DOUBLE_ELIMINATION, ...CARRIED };
  expect(prepareDraw(config, drawId, POLICY_OFF)).toBe(true);
  const initial = structuredClone(storedRecord());
  const left = findTarget(MAIN(2, 1));
  const right = findTarget(MAIN(2, 2));
  const decider = () =>
    defined(snapshot().record.events?.[0].drawDefinitions?.[0].structures?.find((s) => s.structureName === 'Decider'));
  function enter(matchUpId: string, outcome: MatchUpOutcome = { matchUpStatus: DOUBLE_WALKOVER }) {
    expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome, ...CARRIED }).success).toBe(true);
  }

  enter(right);
  enter(left);
  const fresh = decider();
  const match = defined(matchUpsOf(fresh)?.[0]);
  expect(match.matchUpStatus).toBe(DEAD_RUBBER);
  expect(match.winningSide).toBeUndefined();
  expect(match.sideExitProvenance).toBeDefined();
  expect(positionAssignmentsOf(fresh)?.some((a) => a.bye || a.participantId)).toBe(false);

  expect(engine.setState(initial, false).success).toBe(true);
  enter(left, { matchUpStatus: WALKOVER, winningSide: 1 });
  enter(right);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  enter(left);
  expect(recorder).not.toHaveBeenCalled();
  expect(decider()).toStrictEqual(fresh);
});
