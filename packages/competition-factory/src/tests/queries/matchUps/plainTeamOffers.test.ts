import { aggregate, drawId, drawMatches, manualScoring, partial, start, teams, tieFormat } from './teamOfferWalk';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { afterEach, expect, it } from 'vitest';

// constants and types
import {
  COMPASS,
  DOUBLE_ELIMINATION,
  MAIN,
  PLAY_OFF,
  QUALIFYING,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';
import {
  ABANDONED,
  BYE,
  CANCELLED,
  DOUBLE_WALKOVER,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import { EXIT, STATUS } from '@Constants/matchUpActionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import type { HydratedMatchUp } from '@Types/hydrated';

afterEach(() => {
  engine.reset();
});

const at = (roundNumber: number, roundPosition: number, stage = MAIN) =>
  defined(
    drawMatches().find((m) => m.stage === stage && m.roundNumber === roundNumber && m.roundPosition === roundPosition),
  );
const line = (m: HydratedMatchUp, index = 0) => defined(m.tieMatchUps?.[index]);

function enter({ matchUpId }: HydratedMatchUp, outcome: MatchUpOutcome) {
  const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome });
  expect(result.error).toBeUndefined();
  expect(result.success).toBe(true);
}

function noExtraOffers({ matchUpId }: HydratedMatchUp, inContextDrawMatchUps?: HydratedMatchUp[]) {
  const before = structuredClone(storedRecord());
  const { validActions, error } = engine.matchUpActions({ drawId, matchUpId, inContextDrawMatchUps });
  expect(error).toBeUndefined();
  expect(storedRecord()).toStrictEqual(before);
  const complete = defined(validActions).filter(
    (a) => (a.type === STATUS || a.type === EXIT) && a.payload?.outcome && !a.payload.matchUpStatuses,
  );
  expect(complete.map((a) => a.payload?.outcome)).toEqual([]);
}

it('leaves the feeder alone when the final and one of its lines have been called off', () => {
  start(SINGLE_ELIMINATION, { seed: 3, participantsCount: 3, attach: true });
  const first = defined(teams().find((m) => m.roundNumber === 1 && m.matchUpStatus !== BYE));
  const final = at(2, 1);
  enter(line(final), { matchUpStatus: ABANDONED });
  enter(final, { matchUpStatus: CANCELLED });
  enter(first, { matchUpStatus: WALKOVER, winningSide: 2 });
  noExtraOffers(first);
});

it('does not repeat a walkover after the other team arrives and a later line is abandoned', () => {
  start(COMPASS, { seed: 3, participantsCount: 6, format: aggregate, carry: false, attach: true });
  const next = defined(
    teams().find(
      (m) => m.stage === MAIN && m.roundNumber === 2 && m.sides?.filter((s) => s.participantId).length === 1,
    ),
  );
  const present = defined(next.sides?.find((s) => s.participantId)?.sideNumber);
  const feeder = defined(teams().find((m) => m.winnerMatchUpId === next.matchUpId && m.matchUpStatus !== BYE));
  enter(next, { matchUpStatus: WALKOVER, winningSide: present === 1 ? 2 : 1 });
  enter(feeder, { matchUpStatus: RETIRED, winningSide: 2 });
  enter(line(at(3, 1), 2), { matchUpStatus: ABANDONED });
  noExtraOffers(next);
});

it('does not offer a double exit after clearing the line beyond a walkover', () => {
  start(DOUBLE_ELIMINATION, { seed: 3, participantsCount: 2, carry: false, attach: true });
  enter(at(1, 1, PLAY_OFF), { matchUpStatus: ABANDONED });
  const source = at(2, 1);
  enter(source, { matchUpStatus: WALKOVER, winningSide: 1 });
  const deciding = line(at(3, 1));
  enter(deciding, { matchUpStatus: RETIRED, winningSide: 1 });
  enter(deciding, { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } });
  noExtraOffers(source);
});

it('keeps a manual line with only one player out of the complete offers', () => {
  const format = {
    collectionDefinitions: [{ ...tieFormat.collectionDefinitions[0], matchUpCount: 2 }],
    winCriteria: { aggregateValue: true, tallyDirectives: [{ attribute: 'gamesWon', idealRatio: 'high' }] },
  };
  start(SINGLE_ELIMINATION, { seed: 3, participantsCount: 2, format });
  const final = at(2, 1);
  partial(final);
  enter(line(final), { matchUpStatus: WALKOVER, winningSide: 1 });
  manualScoring(final);
  noExtraOffers(line(at(2, 1), 1));
});

it('preserves the individual actions after a double walkover feeds a marked draw', () => {
  expect(
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawType: COMPASS, drawSize: 8 }],
      nonRandom: 3,
      setState: true,
    }).success,
  ).toBe(true);
  const north = defined(
    drawMatches().find((m) => m.structureName === 'North' && m.roundNumber === 1 && m.roundPosition === 1),
  );
  enter(north, { matchUpStatus: ABANDONED });
  enter(at(2, 1), { matchUpStatus: CANCELLED });
  const source = at(1, 2);
  enter(source, { matchUpStatus: DOUBLE_WALKOVER });
  noExtraOffers(source);
});

it('follows the qualifier into the match where the team was placed', () => {
  const first = start(QUALIFYING, { attach: true, carry: false });
  for (const source of teams().filter((m) => m.stage === QUALIFYING && m.roundNumber === 1)) {
    enter(source, { matchUpStatus: WALKOVER, winningSide: 1 });
  }
  const qualifier = defined(first.sides?.find((s) => s.sideNumber === 1)?.participantId);
  const next = defined(teams().find((m) => m.stage === MAIN && m.sides?.some((s) => s.participantId === qualifier)));
  enter(line(next), { matchUpStatus: ABANDONED });
  noExtraOffers(first);
  noExtraOffers(line(first));
});

it('needs both teams and both players in the supplied view before offering a line result', () => {
  const first = start(SINGLE_ELIMINATION, { seed: 151, attach: true });
  const target = line(first);
  const all = defined<HydratedMatchUp[]>(engine.allDrawMatchUps({ drawId, inContext: true }).matchUps);
  const assigned = defined(all.find((m) => m.matchUpId === target.matchUpId));
  const sides = defined(assigned.sides);
  expect(sides.map((s) => s.participantId).filter(Boolean)).toHaveLength(2);
  const offered = engine.matchUpActions({ drawId, matchUpId: target.matchUpId, inContextDrawMatchUps: all });
  expect(offered.validActions).toContainEqual(
    expect.objectContaining({
      type: EXIT,
      payload: expect.objectContaining({ outcome: { matchUpStatus: WALKOVER, winningSide: 1 } }),
    }),
  );
  noExtraOffers(
    target,
    all.filter((m) => m.matchUpId !== first.matchUpId),
  );
  for (const partialSides of [[sides[0]], [sides[0], sides[0]]]) {
    noExtraOffers(
      target,
      all.map((m) => (m === assigned ? { ...m, sides: partialSides } : m)),
    );
  }
});

it('reads a later line with a 0-0 set even when its score strings are absent', () => {
  const first = start(SINGLE_ELIMINATION, { seed: 151, attach: true });
  const later = at(2, 1);
  const all = defined<HydratedMatchUp[]>(engine.allDrawMatchUps({ drawId, inContext: true }).matchUps);
  const next = defined(all.find((m) => m.matchUpId === later.matchUpId));
  const last = line(next);
  expect(last.matchUpStatus).toBe(TO_BE_PLAYED);
  const score = { sets: [{ side1Score: 0, side2Score: 0 }] };
  const marked = all.map((m) =>
    m === next ? { ...m, tieMatchUps: m.tieMatchUps?.map((l) => (l === last ? { ...l, score } : l)) } : m,
  );
  noExtraOffers(first, marked);
  noExtraOffers(line(first), marked);
});
