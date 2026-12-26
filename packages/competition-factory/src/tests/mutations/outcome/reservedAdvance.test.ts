import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { findTarget } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { frozenInstant, snapshot, stored } from './clearRecord';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

import { BYE, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  setClock();
  engine.reset();
});

it.each([false, true])('a first win changes the reservation beside a player, other feeder decided %s', (both) => {
  setClock(frozenInstant);
  const drawId = 'd';
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 8, drawId }],
    nonRandom: 20030739,
    setState: true,
  });
  const main = (roundPosition: number) => findTarget({ structureName: 'Main', roundNumber: 1, roundPosition });
  const consolation = (roundNumber: number, roundPosition = 1) =>
    findTarget({ structureName: 'Consolation', roundNumber, roundPosition });
  const source = main(1);
  const seat = consolation(2);
  const final = consolation(3);
  const notices: string[] = [];
  setSubscriptions({
    subscriptions: {
      [MODIFY_MATCHUP]: (items: { matchUp: { matchUpId: string } }[]) =>
        items.forEach(({ matchUp }) => notices.push(matchUp.matchUpId)),
    },
  });
  const enter = (matchUpId: string, outcome: MatchUpOutcome) => {
    expect(
      engine.setMatchUpStatus({ drawId, matchUpId, outcome, allowChangePropagation: true, propagateExitStatus: false })
        .success,
    ).toBe(true);
  };
  const played = { winningSide: 1 } as const;
  const exit = { winningSide: 1, matchUpStatus: WALKOVER } as const;
  const start = structuredClone(storedRecord());
  function seed(first: MatchUpOutcome) {
    enter(source, first);
    enter(main(2), played);
    if (both) {
      enter(main(3), played);
      enter(main(4), played);
      enter(consolation(1, 2), played);
    }
    enter(consolation(1), { winningSide: 2 });
    return snapshot().record;
  }
  const reserved = seed(played);
  expect(stored(seat).matchUpStatus).toBe(BYE);
  expect(stored(final).drawPositions?.filter(Boolean)).toHaveLength(both ? 2 : 1);
  expect(engine.setState(start, false).success).toBe(true);
  const open = seed(exit);
  expect(stored(seat).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(stored(final).drawPositions?.filter(Boolean)).toHaveLength(both ? 1 : 0);

  const recorder = vi.spyOn(recording, 'recordWholeCall');
  for (const [outcome, expected] of [
    [played, reserved],
    [exit, open],
  ] as const) {
    deleteNotices();
    notices.length = 0;
    enter(source, outcome);
    expect(snapshot().record).toStrictEqual(expected);
    expect(recorder).not.toHaveBeenCalled();
    expect(notices).toEqual(expect.arrayContaining([source, seat, final]));
  }

  enter(source, played);
  const mainSecond = findTarget({ structureName: 'Main', roundNumber: 2, roundPosition: 1 });
  enter(mainSecond, { matchUpStatus: DOUBLE_WALKOVER });
  expect(stored(seat).matchUpStatus).toBe(BYE);
  const standing = structuredClone(stored(final));
  recorder.mockClear();
  notices.length = 0;
  enter(mainSecond, { matchUpStatus: TO_BE_PLAYED, score: { sets: [] } });
  expect(stored(final)).toStrictEqual(standing);
  expect(stored(seat).matchUpStatus).toBe(BYE);
  expect(recorder).not.toHaveBeenCalled();
  expect(notices).not.toContain(final);
  expect(snapshot().record).toStrictEqual(reserved);
});
