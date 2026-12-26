import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { findTarget } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { frozenInstant, snapshot, stored } from './clearRecord';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import {
  BYE,
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

const drawId = 'd';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

function enter(matchUpId: string, outcome: MatchUpOutcome) {
  expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome }).success).toBe(true);
}

const switches = [
  { first: DOUBLE_DEFAULT, second: DOUBLE_WALKOVER, produced: WALKOVER },
  { first: DOUBLE_WALKOVER, second: DOUBLE_DEFAULT, produced: DEFAULTED },
] as const;

it.each(switches.flatMap((row) => [false, true].map((awarded) => ({ ...row, awarded }))))(
  'keeps the standing BYE on $first to $second with a pending or awarded exit (awarded $awarded)',
  ({ first, second, produced, awarded }) => {
    setClock(frozenInstant);
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 8 }],
      nonRandom: 20163074,
      setState: true,
    });
    const main = (roundNumber: number, roundPosition: number) =>
      findTarget({ structureName: 'Main', roundNumber, roundPosition });
    const source = main(2, 2);
    const receiver = main(3, 1);
    const reservation = findTarget({ structureName: 'Consolation', roundNumber: 2, roundPosition: 2 });
    const win: MatchUpOutcome = { matchUpStatus: COMPLETED, winningSide: 1 };
    enter(main(1, 3), win);
    enter(main(1, 4), win);
    if (awarded) {
      enter(main(1, 1), win);
      enter(main(1, 2), win);
      enter(main(2, 1), win);
    }
    expect(stored(reservation).matchUpStatus).toBe(BYE);
    const start = structuredClone(storedRecord());
    enter(source, { matchUpStatus: second });
    const fresh = snapshot().record;
    expect(engine.setState(start, false).success).toBe(true);
    enter(source, { matchUpStatus: first });
    const before = structuredClone(stored(reservation));
    const changed = new Set<string>();
    deleteNotices();
    setSubscriptions({
      subscriptions: {
        [MODIFY_MATCHUP]: (payloads: { matchUp: { matchUpId: string } }[]) =>
          payloads.forEach(({ matchUp }) => changed.add(matchUp.matchUpId)),
      },
    });
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    enter(source, { matchUpStatus: second });
    expect(recorder).not.toHaveBeenCalled();
    expect(changed.has(source)).toBe(true);
    expect(changed.has(receiver)).toBe(true);
    expect(stored(receiver).matchUpStatus).toBe(produced);
    expect(stored(receiver).winningSide).toBe(awarded ? 1 : undefined);
    expect(stored(reservation)).toStrictEqual(before);
    expect(snapshot().record).toStrictEqual(fresh);
  },
);
