import { findTarget, TOPICS, won } from '@Tests/testHarness/outcome/directionFixtures';
import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { setSubscriptions } from '@Global/state/globalState';
import { frozenInstant, snapshot, stored } from './clearRecord';
import { afterEach, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { BYE, COMPLETED, DEFAULTED, RETIRED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { CANNOT_CHANGE_OUTCOME } from '@Constants/errorConditionConstants';
import { COMPASS, PAGE_PLAYOFF } from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const drawId = 'd';
const carry = { propagateExitStatus: true, propagateRetirementAsExit: true, allowChangePropagation: true };
const flags = [true, false, undefined];

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  setClock();
});

function id(structureName: string, roundNumber: number, roundPosition = 1) {
  return findTarget({ structureName, roundNumber, roundPosition });
}

function enter(matchUpId: string, outcome: MatchUpOutcome, options = { propagateExitStatus: false }) {
  const answer = engine.setMatchUpStatus({ drawId, matchUpId, outcome, ...options });
  expect(answer.success, JSON.stringify(answer.error)).toBe(true);
}

// The extra edits advance updatedAt even on a fixed clock. Compare the
// entire stored draw apart from those stamps, then check the source clock.
function wholeDraw() {
  return defined(snapshot().record.events?.[0]?.drawDefinitions?.[0]);
}

function expectCorrected(source: string, before: string, fresh: ReturnType<typeof wholeDraw>) {
  expect(wholeDraw()).toStrictEqual(fresh);
  expect(Date.parse(String(stored(source).updatedAt))).toBeGreaterThan(Date.parse(before));
}

// Start from identical identifiers. At 15 players the exit is pending, at 11 it is awarded.
function prepare(count: number) {
  setClock(frozenInstant);
  const eventType = count === 11 ? 'DOUBLES' : 'SINGLES';
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: COMPASS, drawSize: 16, participantsCount: count, eventType }],
    nonRandom: 1,
    setState: true,
  });
  const unplayed = structuredClone(engine.getTournament().tournamentRecord);
  return (retirement = false) => {
    expect(engine.setState(structuredClone(unplayed)).success).toBe(true);
    for (const position of count === 11 ? [2, 4, 7] : [2, 3, 4, 5, 6, 7, 8]) {
      const matchUpId = id('East', 1, position);
      const played = defined(won(1));
      if (retirement && position === 2) enter(matchUpId, { ...played, matchUpStatus: RETIRED }, carry);
      else enter(matchUpId, played);
    }
    enter(id('East', 2), defined(won(1)));
    return id('East', 1, 2);
  };
}

function playedCorrection(matchUpId: string, propagateExitStatus?: boolean) {
  return engine.setMatchUpStatus({
    drawId,
    matchUpId,
    outcome: defined(won(1)),
    allowChangePropagation: true,
    propagateRetirementAsExit: false,
    ...(propagateExitStatus === undefined ? {} : { propagateExitStatus }),
  });
}

for (const count of [15, 11]) {
  for (const matchUpStatus of [WALKOVER, DEFAULTED] as const) {
    it.each(flags)(
      `a played East win withdraws the ${matchUpStatus} in West at ${count}/16 with propagation %s`,
      (flag) => {
        const play = prepare(count);
        const source = play();
        const fresh = wholeDraw();
        enter(source, { winningSide: 1, matchUpStatus }, carry);
        const relay = id('West', 1);
        const landing = id('West', 2);
        expect(stored(relay).matchUpStatus).toBe(BYE);
        expect(stored(landing).matchUpStatus).toBe(matchUpStatus);

        const before = String(stored(source).updatedAt);
        const recorder = vi.spyOn(recording, 'recordWholeCall');
        expect(playedCorrection(source, flag).success).toBe(true);
        expect(recorder).not.toHaveBeenCalled();
        expect(stored(source).matchUpStatus).toBe(COMPLETED);
        expect(stored(relay).matchUpStatus).toBe(BYE);
        expect(stored(landing).matchUpStatus).toBe(TO_BE_PLAYED);
        expectCorrected(source, before, fresh);
      },
    );
  }

  it(`an East retirement replaces the default with a carried walkover at ${count}/16`, () => {
    const play = prepare(count);
    play(true);
    const fresh = wholeDraw();
    const source = play();
    enter(source, { winningSide: 1, matchUpStatus: DEFAULTED }, carry);
    const landing = id('West', 2);
    expect(stored(landing).matchUpStatus).toBe(DEFAULTED);

    const before = String(stored(source).updatedAt);
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    enter(source, { winningSide: 1, matchUpStatus: RETIRED }, carry);
    expect(recorder).not.toHaveBeenCalled();
    expect(stored(landing).matchUpStatus).toBe(WALKOVER);
    expectCorrected(source, before, fresh);
  });
}

it.each(flags)('a played West final blocks the correction before any write with propagation %s', (flag) => {
  const source = prepare(11)();
  enter(source, { winningSide: 1, matchUpStatus: WALKOVER }, carry);
  const blockingMatchUpId = id('West', 2);
  enter(id('West', 3), defined(won(1)));
  const before = structuredClone(engine.getTournament().tournamentRecord);
  const notify = vi.fn();
  setSubscriptions({ subscriptions: Object.fromEntries(TOPICS.map((topic) => [topic, notify])) });
  const recorder = vi.spyOn(recording, 'recordWholeCall');

  const answer = playedCorrection(source, flag);
  expect(answer.error).toEqual(CANNOT_CHANGE_OUTCOME);
  expect(answer.context).toMatchObject({ blockingMatchUpId });
  expect(recorder).not.toHaveBeenCalled();
  expect(notify).not.toHaveBeenCalled();
  expect(engine.getTournament().tournamentRecord).toStrictEqual(before);
});

it('a linked Qualifier winner keeps the final positions while the other finalist is withdrawn', () => {
  setClock(frozenInstant);
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: PAGE_PLAYOFF, drawSize: 4 }],
    nonRandom: 816040,
    setState: true,
  });
  const source = id('Qualifier 1', 1);
  const propagate = { propagateExitStatus: true };
  enter(source, { matchUpStatus: WALKOVER, winningSide: 1 }, propagate);
  enter(id('Eliminator', 1), { matchUpStatus: WALKOVER, winningSide: 2 }, propagate);
  const final = id('Final', 1);
  const seats = () => positionAssignmentsOf(wholeDraw().structures?.find((s) => s.structureName === 'Final'));
  const winner = defined(seats()?.[0].participantId);
  expect(seats()?.[1].participantId).toBeDefined();

  enter(source, defined(won(1)), propagate);
  expect(stored(final).drawPositions).toEqual([1, 2]);
  expect(seats()?.[0].participantId).toBe(winner);
  expect(seats()?.[1].participantId).toBeUndefined();
});
