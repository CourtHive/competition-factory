import { findTarget, won } from '@Tests/testHarness/outcome/directionFixtures';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { draw, frozenInstant } from './clearRecord';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { COMPASS, FEED_IN_CHAMPIONSHIP, FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { DOUBLES_EVENT, SINGLES_EVENT } from '@Constants/eventConstants';
import { MODIFY_SEED_ASSIGNMENTS } from '@Constants/topicConstants';
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

const cases = [FIRST_MATCH_LOSER_CONSOLATION, COMPASS, FEED_IN_CHAMPIONSHIP].flatMap((drawType) =>
  [SINGLES_EVENT, DOUBLES_EVENT].map((eventType) => ({ drawType, eventType })),
);

it.each(cases)('places a losing seed in $drawType and announces it once for $eventType', ({ drawType, eventType }) => {
  setClock(frozenInstant);
  const drawId = 'd';
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType, eventType, drawSize: 8, seedsCount: 2 }],
    nonRandom: 44,
    setState: true,
  });
  const structureName = drawType === COMPASS ? 'East' : 'Main';
  const target = drawType === COMPASS ? 'West' : 'Consolation';
  const at = (name: string) => draw().structures!.find((s) => s.structureName === name)!;
  const matchUpId = findTarget({ structureName, roundNumber: 1, roundPosition: 1 });
  const seeds = structuredClone(at(structureName).seedAssignments!);
  const seed = seeds.find((s) => s.seedNumber === 1)!;
  expect(at(target).seedAssignments).toEqual([]);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  const delivered: unknown[] = [];
  deleteNotices();
  setSubscriptions({ subscriptions: { [MODIFY_SEED_ASSIGNMENTS]: (data: unknown[]) => delivered.push(...data) } });
  expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome: won(2) }).success).toBe(true);
  expect(recorder).not.toHaveBeenCalled();
  const { participantId, seedNumber, seedValue, seedingBasis } = seed;
  const received = [{ participantId, seedNumber, seedValue, seedingBasis }];
  expect(at(target).seedAssignments).toStrictEqual(received);
  expect(at(structureName).seedAssignments).toStrictEqual(seeds);
  expect(delivered).toStrictEqual([
    expect.objectContaining({ structureId: at(target).structureId, drawId, seedAssignments: received }),
  ]);
  expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome: { matchUpStatus: TO_BE_PLAYED } }).success).toBe(true);
  expect(recorder).not.toHaveBeenCalled();
  expect(at(target).seedAssignments).toStrictEqual([]);
  expect(at(structureName).seedAssignments).toStrictEqual(seeds);
});
