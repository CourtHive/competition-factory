import { generateOutcomeFromScoreString } from '@Scoring/parse/outcomeFromScoreString';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { findTarget } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { frozenInstant, snapshot, stored } from './clearRecord';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

import { DEFAULTED, RETIRED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS } from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const drawId = 'd';
afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

const changes = ([WALKOVER, DEFAULTED] as const).flatMap((previous) =>
  [true, false].flatMap((propagate) => [false, true].map((retire) => ({ previous, propagate, retire }))),
);

it.each(changes)(
  'changes a direct $previous carry, propagate $propagate, retired $retire',
  ({ previous, propagate, retire }) => {
    setClock(frozenInstant);
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawType: COMPASS, drawSize: 16 }],
      nonRandom: 1,
      setState: true,
    });
    const first = (structureName: string) => findTarget({ structureName, roundNumber: 1, roundPosition: 1 });
    const source = first('East');
    const receiver = first('West');
    const enter = (outcome: MatchUpOutcome, propagateExitStatus: boolean) => {
      const result = engine.setMatchUpStatus({ drawId, matchUpId: source, outcome, propagateExitStatus });
      expect(result.success).toBe(true);
    };
    const label = previous === DEFAULTED ? WALKOVER : DEFAULTED;
    const next: MatchUpOutcome = retire
      ? {
          ...generateOutcomeFromScoreString({ scoreString: '6-1 2-1', winningSide: 1 }).outcome,
          matchUpStatus: RETIRED,
        }
      : { matchUpStatus: label, winningSide: 1 };
    const start = structuredClone(storedRecord());
    enter(next, propagate);
    const fresh = snapshot().record;
    expect(engine.setState(start, false).success).toBe(true);
    enter({ matchUpStatus: previous, winningSide: 1 }, true);
    expect(stored(receiver).matchUpStatus).toBe(previous);
    const changed = new Set<string>();
    deleteNotices();
    setSubscriptions({
      subscriptions: {
        [MODIFY_MATCHUP]: (payloads: { matchUp: { matchUpId: string } }[]) =>
          payloads.forEach(({ matchUp }) => changed.add(matchUp.matchUpId)),
      },
    });
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    enter(next, propagate);
    expect(recorder.mock.calls).toHaveLength(0);
    expect(stored(receiver).matchUpStatus).toBe(propagate && !retire ? label : TO_BE_PLAYED);
    expect(changed.has(source)).toBe(true);
    expect(changed.has(receiver)).toBe(true);
    expect(snapshot().record).toStrictEqual(fresh);
  },
);
