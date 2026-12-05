import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, describe, expect, it } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';

// constants
import { LADDER, MAIN, QUALIFYING, ROUND_ROBIN, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { BYE_ADVANCEMENT_PLAYED } from '@Query/drawDefinition/positionActionRefusal';
import { SWAP_PARTICIPANTS } from '@Constants/positionActionConstants';
import { topicConstants } from '@Constants/topicConstants';
import { BYE } from '@Constants/matchUpStatusConstants';
import {
  CONTRADICTORY_POSITION_ACTION,
  INVALID_DRAW_POSITION,
  INVALID_VALUES,
} from '@Constants/errorConditionConstants';

/**
 * `swapDrawPositionAssignments` ACCEPTS ANY TWO SEATS OF THE STRUCTURE, AND NEVER THROWS.
 *
 * A seat holds a participant (P), nobody (E), a BYE (B), a reservation for a qualifier (Q) or a placed qualifier (PQ).
 * Swapping two seats exchanges what they hold. A BYE that moves is removed and placed again, so the opponent it
 * advanced is taken back and its new opponent is advanced.
 *
 * Found by randomized testing: a BYE swapped with a seat emptied by `removeDrawPositionAssignment` threw a TypeError,
 * and a BYE swapped with an unfilled qualifier seat moved the BYE flag but left the advancement where it was.
 */

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
});

const SEAT_KINDS = ['P', 'E', 'B', 'Q', 'PQ'] as const;
type SeatKind = (typeof SEAT_KINDS)[number];

const recordNow = () => structuredClone(tournamentEngine.getTournament().tournamentRecord);
const structureOf = (drawId: string, stage = MAIN) =>
  tournamentEngine.getEvent({ drawId }).drawDefinition.structures.find((s: any) => s.stage === stage);
const assignmentsOf = (structure: any) =>
  structure.positionAssignments ?? structure.structures.flatMap((group: any) => group.positionAssignments);
const kindOf = (assignment: any): SeatKind => {
  if (assignment.bye) return 'B';
  if (assignment.qualifier) return assignment.participantId ? 'PQ' : 'Q';
  return assignment.participantId ? 'P' : 'E';
};
const kindAt = (structure: any, drawPosition: number) =>
  kindOf(assignmentsOf(structure).find((assignment: any) => assignment.drawPosition === drawPosition));
const swap = (drawId: string, structureId: string, drawPositions: number[]) =>
  tournamentEngine.swapDrawPositionAssignments({ drawPositions, structureId, drawId });
const inconsistencies = (drawId: string) =>
  (tournamentEngine.getDrawInconsistencies({ drawId }).inconsistencies ?? []).filter(
    (i: any) => i.severity === 'error',
  );
const { outcome: played } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
const cleared = { matchUpStatus: 'TO_BE_PLAYED', score: { scoreStringSide1: '', scoreStringSide2: '' } };

/**
 * Every first-round matchUp of an elimination structure agrees with its seats: it is a BYE exactly when one seat is a
 * BYE, the BYE's opponent has advanced, and nobody has advanced from a matchUp that is not a BYE (no results are
 * entered here).
 */
function byeContradictions(drawId: string) {
  const structure = structureOf(drawId);
  const seat = Object.fromEntries(structure.positionAssignments.map((a: any) => [a.drawPosition, a]));
  const matchUps = tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps.filter((m: any) => m.structureId === structure.structureId);
  const contradictions: string[] = [];
  for (const matchUp of matchUps.filter((m: any) => m.roundNumber === 1)) {
    const [a, b] = matchUp.drawPositions;
    const byeSeats = [a, b].filter((drawPosition) => seat[drawPosition].bye);
    const next = matchUps.find((m: any) => m.matchUpId === matchUp.winnerMatchUpId);
    const advanced = (next.drawPositions ?? []).filter((drawPosition: number) => [a, b].includes(drawPosition));
    if ((matchUp.matchUpStatus === BYE) !== byeSeats.length > 0)
      contradictions.push(`${a}-${b} ${matchUp.matchUpStatus}`);
    if (byeSeats.length === 1 && !advanced.includes(byeSeats[0] === a ? b : a)) contradictions.push(`${a}-${b} stays`);
    if (!byeSeats.length && advanced.length) contradictions.push(`${a}-${b} advanced ${advanced}`);
  }
  return contradictions;
}

/** SINGLE_ELIMINATION 8: the BYE is at 2, so 1 has advanced; 3 is then emptied */
function reportedDraw() {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, participantsCount: 7 }],
    nonRandom: 1,
    setState: true,
  });
  const { structureId } = structureOf(drawId);
  expect(kindAt(structureOf(drawId), 2)).toEqual('B');
  expect(tournamentEngine.removeDrawPositionAssignment({ drawPosition: 3, structureId, drawId }).success).toEqual(true);
  expect(kindAt(structureOf(drawId), 3)).toEqual('E');
  return { drawId, structureId };
}

describe('a BYE swapped with an emptied seat', () => {
  it.each([
    [2, 3],
    [3, 2],
  ])('moves the BYE: drawPositions [%i, %i]', (...drawPositions) => {
    const { drawId, structureId } = reportedDraw();
    const result: any = swap(drawId, structureId, drawPositions);
    expect(result.success).toEqual(true);

    const structure = structureOf(drawId);
    expect(kindAt(structure, 2)).toEqual('E');
    expect(kindAt(structure, 3)).toEqual('B');
    // 1 is taken back from round 2, and 4 goes through on the BYE
    expect(byeContradictions(drawId)).toEqual([]);
    expect(inconsistencies(drawId)).toEqual([]);
  });

  it('is refused, writing nothing, once the opponent the BYE advanced has played on', () => {
    const { drawId, structureId } = reportedDraw();
    // 5 is emptied instead of 3, so 3-4 and then 1's round-2 matchUp can be played
    expect(swap(drawId, structureId, [3, 5]).success).toEqual(true);
    const matchUps = () => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
    const at = (roundNumber: number, roundPosition: number) =>
      matchUps().find((m: any) => m.roundNumber === roundNumber && m.roundPosition === roundPosition);
    for (const [roundNumber, roundPosition] of [
      [1, 2],
      [2, 1],
    ]) {
      const { matchUpId } = at(roundNumber, roundPosition);
      expect(tournamentEngine.setMatchUpStatus({ outcome: played, matchUpId, drawId }).success).toEqual(true);
    }

    const before = recordNow();
    const result: any = swap(drawId, structureId, [2, 5]);
    expect(result.error).toEqual(CONTRADICTORY_POSITION_ACTION);
    expect(result.context.mustClear).toEqual([
      expect.objectContaining({ matchUpId: at(2, 1).matchUpId, reason: BYE_ADVANCEMENT_PLAYED }),
    ]);
    expect(recordNow()).toEqual(before);

    const { matchUpId } = at(2, 1);
    expect(tournamentEngine.setMatchUpStatus({ outcome: cleared, matchUpId, drawId }).success).toEqual(true);
    expect(swap(drawId, structureId, [2, 5]).success).toEqual(true);
    expect(kindAt(structureOf(drawId), 5)).toEqual('B');
    expect(inconsistencies(drawId)).toEqual([]);
  });

  it('is offered by positionActions only toward seats that hold something, and each offer is accepted', () => {
    const { drawId, structureId } = reportedDraw();
    const { validActions } = tournamentEngine.positionActions({ drawPosition: 2, structureId, drawId });
    const offered = validActions
      .find(({ type }: any) => type === SWAP_PARTICIPANTS)
      .availableAssignments.map(({ drawPosition }: any) => drawPosition);
    expect(offered).not.toContain(3);
    expect(offered.length).toBeGreaterThan(0);

    for (const drawPosition of offered) {
      const before = recordNow();
      expect(swap(drawId, structureId, [2, drawPosition]).success).toEqual(true);
      expect(byeContradictions(drawId)).toEqual([]);
      tournamentEngine.setState(before);
    }
  });
});

/** a MAIN of 8 fed by a 4-draw QUALIFYING: seats 4 and 5 are reserved for its two qualifiers */
function qualifyingDraw(drawId: string) {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        qualifyingProfiles: [
          {
            structureProfiles: [
              { stageSequence: 1, drawSize: 4, qualifyingPositions: 2, drawType: SINGLE_ELIMINATION },
            ],
          },
        ],
        drawSize: 8,
        drawId,
      },
    ],
    nonRandom: 1,
    setState: true,
  });
}

function qualifierIds(drawId: string) {
  const qualifying = structureOf(drawId, QUALIFYING);
  const inQualifying = () =>
    tournamentEngine
      .allDrawMatchUps({ drawId, inContext: true })
      .matchUps.filter((m: any) => m.structureId === qualifying.structureId);
  for (const { matchUpId } of inQualifying()) {
    expect(tournamentEngine.setMatchUpStatus({ outcome: played, matchUpId, drawId }).success).toEqual(true);
  }
  return inQualifying().map((m: any) => m.sides.find((side: any) => side.sideNumber === m.winningSide).participantId);
}

/** gives seat `drawPosition` (a reserved qualifier seat) the kind asked for */
function makeSeat({ drawId, drawPosition, kind, spares, qualifiers }) {
  if (kind === 'Q') return undefined;
  const { structureId } = structureOf(drawId);
  const params = { drawPosition, structureId, drawId };
  let result: any = tournamentEngine.removeDrawPositionAssignment(params);
  expect(result.success).toEqual(true);
  if (kind === 'B') result = tournamentEngine.assignDrawPositionBye(params);
  if (kind === 'P') result = tournamentEngine.assignDrawPosition({ ...params, participantId: spares.shift() });
  if (kind === 'PQ') {
    expect(tournamentEngine.assignDrawPosition({ ...params, qualifier: true }).success).toEqual(true);
    result = tournamentEngine.qualifierDrawPositionAssignment({
      ...params,
      qualifyingParticipantId: qualifiers.shift(),
    });
  }
  expect(result.success).toEqual(true);
  expect(kindAt(structureOf(drawId), drawPosition)).toEqual(kind);
  return undefined;
}

const pairs = SEAT_KINDS.flatMap((first) => SEAT_KINDS.map((second) => [first, second]));

describe('SINGLE_ELIMINATION: every pair of seat kinds swaps', () => {
  it.each(pairs)('%s at 4 with %s at 5', (first, second) => {
    const drawId = `swap-${first}-${second}`;
    qualifyingDraw(drawId);
    const { structureId } = structureOf(drawId);
    // participants freed from seats 1 and 8 fill P seats; seats 1 and 8 are not beside 4 or 5
    const spares = [1, 8].map(
      (drawPosition) =>
        tournamentEngine.removeDrawPositionAssignment({ drawPosition, structureId, drawId }).participantId,
    );
    const qualifiers = [first, second].includes('PQ') ? qualifierIds(drawId) : [];
    makeSeat({ drawId, drawPosition: 4, kind: first, spares, qualifiers });
    makeSeat({ drawId, drawPosition: 5, kind: second, spares, qualifiers });
    expect(byeContradictions(drawId)).toEqual([]);

    const result: any = swap(drawId, structureId, [4, 5]);
    expect(result.success).toEqual(true);
    const structure = structureOf(drawId);
    expect([kindAt(structure, 4), kindAt(structure, 5)]).toEqual([second, first]);
    expect(byeContradictions(drawId)).toEqual([]);
    expect(inconsistencies(drawId)).toEqual([]);
  });
});

describe('ROUND_ROBIN: every pair of P, E and B seats swaps', () => {
  const roundRobinPairs = pairs.filter((pair) => pair.every((kind) => ['P', 'E', 'B'].includes(kind)));

  it.each(roundRobinPairs)('%s with %s', (first, second) => {
    // two groups of 4 with 6 participants: one BYE in each group
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType: ROUND_ROBIN, drawSize: 8, participantsCount: 6 }],
      nonRandom: 1,
      setState: true,
    });
    const container = structureOf(drawId);
    const { structureId } = container;
    const group = container.structures[0].positionAssignments.map(({ drawPosition }: any) => drawPosition);
    const byeSeat = group.find((drawPosition: number) => kindAt(container, drawPosition) === 'B');
    const [a, b] = group.filter((drawPosition: number) => drawPosition !== byeSeat);
    // seat a takes the first kind and seat b the second; the group's BYE is moved onto them, or removed
    const seats = { [a]: first, [b]: second };
    for (const drawPosition of [a, b]) {
      if (seats[drawPosition] === 'P') continue;
      expect(tournamentEngine.removeDrawPositionAssignment({ drawPosition, structureId, drawId }).success).toEqual(
        true,
      );
    }
    const byeTargets = [a, b].filter((drawPosition) => seats[drawPosition] === 'B');
    if (byeTargets.length) {
      expect(swap(drawId, structureId, [byeSeat, byeTargets[0]]).success).toEqual(true);
    }
    for (const drawPosition of byeTargets.slice(1)) {
      expect(tournamentEngine.assignDrawPositionBye({ drawPosition, structureId, drawId }).success).toEqual(true);
    }
    expect([kindAt(structureOf(drawId), a), kindAt(structureOf(drawId), b)]).toEqual([first, second]);

    const result: any = swap(drawId, structureId, [a, b]);
    expect(result.success).toEqual(true);
    const after = structureOf(drawId);
    expect([kindAt(after, a), kindAt(after, b)]).toEqual([second, first]);
    for (const matchUp of tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps) {
      const hasBye = matchUp.drawPositions.some((drawPosition: number) => kindAt(after, drawPosition) === 'B');
      expect(matchUp.matchUpStatus === BYE).toEqual(hasBye);
    }
  });
});

describe('drawPositions that are not two seats of the structure are refused, writing nothing', () => {
  it.each([
    { drawPositions: [4, 4], error: INVALID_VALUES },
    { drawPositions: [2, 2], error: INVALID_VALUES },
    { drawPositions: [4, 99], error: INVALID_DRAW_POSITION },
    { drawPositions: [2, 99], error: INVALID_DRAW_POSITION },
    { drawPositions: [0, 4], error: INVALID_DRAW_POSITION },
  ])('$drawPositions', ({ drawPositions, error }) => {
    // before 8.0.0, [4, 4], [4, 99] and [0, 4] reported success and emptied seat 4, and the BYE rows threw
    const { drawId, structureId } = reportedDraw();
    const before = recordNow();
    const result: any = swap(drawId, structureId, drawPositions);
    expect(result.error).toEqual(error);
    expect(recordNow()).toEqual(before);
  });

  it('a seat a matchUp lists but no positionAssignment records is swapped as an empty seat', () => {
    const { drawId, structureId } = reportedDraw();
    const record = recordNow();
    const structure = record.events[0].drawDefinitions[0].structures[0];
    structure.positionAssignments = structure.positionAssignments.filter(({ drawPosition }: any) => drawPosition !== 3);
    tournamentEngine.setState(record);
    const { participantId } = structureOf(drawId).positionAssignments.find(
      ({ drawPosition }: any) => drawPosition === 4,
    );

    const result: any = swap(drawId, structureId, [4, 3]);
    expect(result.success).toEqual(true);
    const seats = structureOf(drawId).positionAssignments;
    expect(seats.find(({ drawPosition }: any) => drawPosition === 3).participantId).toEqual(participantId);
    expect(kindAt(structureOf(drawId), 4)).toEqual('E');
  });
});

describe('LADDER: a rank the structure does not have', () => {
  it('is refused, writing nothing and sending no notices', () => {
    // found by randomized testing: this call reported success and wrote to the record
    mocksEngine.generateTournamentRecord({
      drawProfiles: [
        {
          drawId: 'd',
          drawType: LADDER,
          drawSize: 8,
          participantsCount: 5,
          alternatesCount: 2,
          automated: true,
        },
      ],
      startDate: '2026-04-01',
      endDate: '2026-04-07',
      nonRandom: 12,
      setState: true,
    });
    const drawId = 'd';
    for (const { participantId } of recordNow().participants.slice(0, 4)) {
      const added: any = tournamentEngine.addLadderParticipant({
        participantId,
        addedAt: '2026-03-01T10:00:00Z',
        drawId,
      });
      expect(added.success).toEqual(true);
    }
    const [defender, challenger] = recordNow().participants;
    const issued: any = tournamentEngine.issueChallenge({
      challengerParticipantId: challenger.participantId,
      defenderParticipantId: defender.participantId,
      issuedAt: '2026-03-01T11:00:00Z',
      drawId,
    });
    expect(issued.success).toEqual(true);
    const accepted: any = tournamentEngine.acceptChallenge({
      respondedAt: '2026-03-02T10:00:00Z',
      matchUpId: issued.matchUpId,
      drawId,
    });
    expect(accepted.success).toEqual(true);

    const structure = tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0];
    expect(structure.positionAssignments.map(({ drawPosition }: any) => drawPosition)).toEqual([1, 2, 3, 4]);
    const matchUps = tournamentEngine.allDrawMatchUps({ drawId }).matchUps;
    expect(matchUps.length).toBeGreaterThan(0);
    expect(matchUps.some((matchUp: any) => matchUp.drawPositions?.includes(100012))).toEqual(false);

    const before = JSON.stringify(recordNow());
    const notices: any[] = [];
    const subscriptions = Object.fromEntries(
      Object.values(topicConstants).map((topic) => [topic, (payloads: any) => notices.push({ topic, payloads })]),
    );
    setSubscriptions({ subscriptions });
    const result: any = swap(drawId, structure.structureId, [1, 100012]);
    setSubscriptions({ subscriptions: {} });

    expect(result.error).toEqual(INVALID_DRAW_POSITION);
    expect(JSON.stringify(recordNow())).toEqual(before);
    expect(notices).toEqual([]);
  });
});
