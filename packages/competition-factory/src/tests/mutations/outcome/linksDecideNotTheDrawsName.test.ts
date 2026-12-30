import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { addGoesTo } from '@Query/matchUps/addGoesTo';
import { afterEach, describe, expect, it } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { DEFAULTED, DOUBLE_WALKOVER, RETIRED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { DrawLink, SideExitProvenance, Structure } from '@Types/tournamentTypes';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { SINGLES } from '@Constants/matchUpTypes';
import {
  BOTTOM_UP,
  COMPASS,
  CONSOLATION,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  LOSER,
  MAIN,
  OLYMPIC,
  PLAY_OFF,
  PLAYOFF,
  ROUND_OUTCOME,
  TOP_DOWN,
} from '@Constants/drawDefinitionConstants';

/**
 * A draw generated under a name and a draw with no name, whose structures and links are written out here, take the
 * same results the same way. Both hold the same players in the same places of the first structure. The same calls
 * are made on each, and after every call the two agree: accepted or refused with the same error, and the same
 * players, statuses, winners, scores and exits in every match, and the same seats in every structure.
 */
const drawId = 'links-decide';

/** how many exits a match records as having arrived from another match */
function carriedExits(matchUp: { sideExitProvenance?: SideExitProvenance }) {
  return Object.values(matchUp.sideExitProvenance ?? {}).filter((receipt) => receipt.matchUpStatus).length;
}

afterEach(() => engine.reset());

type Shape = {
  /** the drawPositions each match starts with, by round */
  structures: { stage: string; stageSequence: number; roundOffset?: number; seats: number; rounds: number[][][] }[];
  /** the losers of a round of one structure go to a round of another */
  links: { from: number; round: number; to: number; target: number; feedProfile: string; linkCondition?: string }[];
};

const eight = [
  [
    [1, 2],
    [3, 4],
    [5, 6],
    [7, 8],
  ],
  [[], []],
  [[]],
];

/** eight players; first-round losers play off, and so do the losers of each second round */
const fourBrackets: Shape = {
  structures: [
    { stage: MAIN, stageSequence: 1, seats: 8, rounds: eight },
    {
      stage: PLAY_OFF,
      stageSequence: 2,
      roundOffset: 1,
      seats: 4,
      rounds: [
        [
          [1, 2],
          [3, 4],
        ],
        [[]],
      ],
    },
    { stage: PLAY_OFF, stageSequence: 2, roundOffset: 2, seats: 2, rounds: [[[1, 2]]] },
    { stage: PLAY_OFF, stageSequence: 3, roundOffset: 2, seats: 2, rounds: [[[1, 2]]] },
  ],
  links: [
    { from: 1, round: 1, to: 3, target: 1, feedProfile: TOP_DOWN },
    { from: 0, round: 1, to: 1, target: 1, feedProfile: TOP_DOWN },
    { from: 0, round: 2, to: 2, target: 1, feedProfile: TOP_DOWN },
  ],
};
/** first-round losers play a consolation, joined in its second round by second-round losers who had not played */
const firstMatchLosers: Shape = {
  structures: [
    { stage: MAIN, stageSequence: 1, seats: 8, rounds: eight },
    {
      stage: CONSOLATION,
      stageSequence: 1,
      seats: 6,
      rounds: [
        [
          [3, 4],
          [5, 6],
        ],
        [[1], [2]],
        [[]],
      ],
    },
  ],
  links: [
    { from: 0, round: 1, to: 1, target: 1, feedProfile: TOP_DOWN },
    { from: 0, round: 2, to: 1, target: 2, feedProfile: TOP_DOWN, linkCondition: 'FIRST_MATCHUP' },
  ],
};
/** the losers of every round but the last feed into one consolation */
const everyRoundFeeds: Shape = {
  structures: [
    { stage: MAIN, stageSequence: 1, seats: 8, rounds: eight },
    {
      stage: CONSOLATION,
      stageSequence: 1,
      seats: 7,
      rounds: [
        [
          [4, 5],
          [6, 7],
        ],
        [[2], [3]],
        [[]],
        [[1]],
      ],
    },
  ],
  links: [
    { from: 0, round: 1, to: 1, target: 1, feedProfile: TOP_DOWN },
    { from: 0, round: 2, to: 1, target: 2, feedProfile: BOTTOM_UP },
    { from: 0, round: 3, to: 1, target: 4, feedProfile: TOP_DOWN },
  ],
};
/** first-round losers play a consolation of their own */
const firstRoundLosers: Shape = {
  structures: [
    { stage: MAIN, stageSequence: 1, seats: 8, rounds: eight },
    {
      stage: CONSOLATION,
      stageSequence: 1,
      seats: 4,
      rounds: [
        [
          [1, 2],
          [3, 4],
        ],
        [[]],
      ],
    },
  ],
  links: [{ from: 0, round: 1, to: 1, target: 1, feedProfile: TOP_DOWN }],
};

function named(drawType: string) {
  const generated = mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawType, drawId }],
    nonRandom: 1,
    setState: true,
  });
  expect(generated.success).toBe(true);
}

/** The same tournament, its draw replaced by structures and links written out from the shape. It has no drawType. */
function byHand(shape: Shape, drawType: string) {
  named(drawType);
  const record = structuredClone(storedRecord());
  const draw = defined(record.events?.[0].drawDefinitions?.[0]);
  const placed = defined(positionAssignmentsOf(draw.structures?.[0]));
  const structureId = (index: number) => `structure-${index}`;
  draw.structures = shape.structures.map(
    ({ stage, stageSequence, roundOffset, seats, rounds }, index) =>
      ({
        structureId: structureId(index),
        structureName: `Structure ${index + 1}`,
        finishingPosition: ROUND_OUTCOME,
        matchUpType: SINGLES,
        seedAssignments: [],
        stageSequence,
        stage,
        ...(roundOffset && { roundOffset }),
        positionAssignments: Array.from({ length: seats }, (_, seat) => ({
          drawPosition: seat + 1,
          ...(index === 0 && { participantId: placed[seat].participantId }),
        })),
        matchUps: rounds.flatMap((round, r) =>
          round.map((drawPositions, p) => ({
            matchUpId: `match-${index}-${r + 1}-${p + 1}`,
            drawPositions: [...drawPositions],
            matchUpStatus: TO_BE_PLAYED,
            roundPosition: p + 1,
            roundNumber: r + 1,
          })),
        ),
      }) as Structure,
  );
  draw.links = shape.links.map(
    ({ from, round, to, target, feedProfile, linkCondition }) =>
      ({
        linkType: LOSER,
        source: { structureId: structureId(from), roundNumber: round },
        target: { structureId: structureId(to), roundNumber: target, feedProfile },
        ...(linkCondition && { linkCondition }),
      }) as DrawLink,
  );
  delete draw.drawType;
  // where each match sends its winner and loser follows from the structures and links alone
  expect(addGoesTo({ drawDefinition: draw }).error).toBeUndefined();
  expect(engine.setState(record).success).toBe(true);
  expect(engine.getEvent({ drawId }).drawDefinition?.drawType).toBeUndefined();
}

/** every match and seat by place: structure by its order in the draw, then round and position */
function read() {
  const draw = defined(storedRecord().events?.[0].drawDefinitions?.[0]);
  const order = new Map((draw.structures ?? []).map((structure, index) => [structure.structureId, index]));
  const matches = engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
  const place = (m: (typeof matches)[number]) => [order.get(m.structureId), m.roundNumber, m.roundPosition].join('/');
  return {
    ids: new Map<string, string>(matches.map((m) => [place(m), m.matchUpId])),
    standing: {
      matches: matches
        .map((m) => ({
          at: place(m),
          players: (m.sides ?? []).map((side) => side.participantId ?? (side.bye ? 'BYE' : undefined)),
          exits: carriedExits(m),
          score: m.score?.scoreStringSide1 ?? '',
          status: m.matchUpStatus,
          winner: m.winningSide,
        }))
        .sort((a, b) => a.at.localeCompare(b.at)),
      seats: (draw.structures ?? []).map((structure) =>
        (positionAssignmentsOf(structure) ?? []).map((seat) => [seat.drawPosition, seat.participantId, !!seat.bye]),
      ),
    },
  };
}

const scored = (winningSide: number) =>
  mocks.generateOutcomeFromScoreString({ scoreString: '6-3 6-4', winningSide }).outcome;
const retired = mocks.generateOutcomeFromScoreString({
  scoreString: '6-3 2-1',
  matchUpStatus: RETIRED,
  winningSide: 1,
});
const calls: { name: string; outcome: MatchUpOutcome; propagateExitStatus?: boolean }[] = [
  { name: 'side 1 wins', outcome: scored(1) },
  { name: 'side 2 wins', outcome: scored(2) },
  { name: 'side 1 wins, exits carried', outcome: scored(1), propagateExitStatus: true },
  {
    name: 'walkover to side 1, carried',
    outcome: { matchUpStatus: WALKOVER, winningSide: 1 },
    propagateExitStatus: true,
  },
  {
    name: 'walkover to side 2, not carried',
    outcome: { matchUpStatus: WALKOVER, winningSide: 2 },
    propagateExitStatus: false,
  },
  {
    name: 'default to side 2, carried',
    outcome: { matchUpStatus: DEFAULTED, winningSide: 2 },
    propagateExitStatus: true,
  },
  { name: 'side 2 retires', outcome: retired.outcome },
  { name: 'double walkover', outcome: { matchUpStatus: DOUBLE_WALKOVER } },
  { name: 'clear', outcome: { matchUpStatus: TO_BE_PLAYED } },
];

/** a repeatable sequence of picks */
function picker(seed: number) {
  let state = seed >>> 0;
  return (count: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 4294967296) * count);
  };
}

const steps = 30;
const seeds = Array.from({ length: 12 }, (_, index) => index + 1);

function play(build: () => void, script: (readonly [string, number])[]) {
  build();
  return script.map(([place, call]) => {
    const { outcome, propagateExitStatus } = calls[call];
    const result = engine.setMatchUpStatus({
      matchUpId: defined(read().ids.get(place), place),
      outcome: structuredClone(outcome),
      ...(propagateExitStatus !== undefined && { propagateExitStatus }),
      drawId,
    });
    return { accepted: !!result.success, error: result.error?.code, standing: read().standing };
  });
}

describe.each([
  [COMPASS, fourBrackets],
  [OLYMPIC, fourBrackets],
  [PLAYOFF, fourBrackets],
  [FIRST_MATCH_LOSER_CONSOLATION, firstMatchLosers],
  [FEED_IN_CHAMPIONSHIP, everyRoundFeeds],
  [FIRST_ROUND_LOSER_CONSOLATION, firstRoundLosers],
] as const)('%s and the same structures and links without a name', (drawType, shape) => {
  it('start as the same draw', () => {
    named(drawType);
    const generated = read();
    byHand(shape, drawType);
    const written = read();
    expect([...written.ids.keys()].sort()).toEqual([...generated.ids.keys()].sort());
    expect(written.standing).toStrictEqual(generated.standing);
  });

  it.each(seeds)('take the same results the same way (sequence %i)', (seed) => {
    const pick = picker(seed * 7919);
    named(drawType);
    const places = [...read().ids.keys()].sort();
    const script = Array.from({ length: steps }, () => [places[pick(places.length)], pick(calls.length)] as const);
    const told = script.map(([place, call]) => `${place} ${calls[call].name}`);

    const generated = play(() => named(drawType), script);
    const written = play(() => byHand(shape, drawType), script);

    for (let step = 0; step < steps; step++) {
      expect(written[step], `after: ${told.slice(0, step + 1).join(', ')}`).toStrictEqual(generated[step]);
    }
    // the sequence did enter results
    expect(generated.filter((step) => step.accepted).length).toBeGreaterThanOrEqual(5);
  });
});

it('the sequences together reach refusals, carried exits and BYEs placed for exits', () => {
  const seen = { refused: 0, exits: 0, byes: 0 };
  for (const seed of seeds) {
    const pick = picker(seed * 7919);
    named(COMPASS);
    const places = [...read().ids.keys()].sort();
    const script = Array.from({ length: steps }, () => [places[pick(places.length)], pick(calls.length)] as const);
    for (const step of play(() => named(COMPASS), script)) {
      if (!step.accepted) seen.refused += 1;
      if (step.standing.matches.some((match) => match.exits)) seen.exits += 1;
      if (step.standing.seats.slice(1).some((seats) => seats.some(([, , bye]) => bye))) seen.byes += 1;
    }
  }
  expect(seen.refused).toBeGreaterThan(0);
  expect(seen.exits).toBeGreaterThan(0);
  expect(seen.byes).toBeGreaterThan(0);
});
