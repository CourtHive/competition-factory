import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { ADAPTIVE, LUCKY_DRAW, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';

// `luckyDrawAdvancement` gives each participant it advances a fresh drawPosition in the next round's matchUps, beside
// the seat they already hold. Those seats are not duplicates. Any other second seat in the same structure still is:
// planted by hand, each must be reported.

const DUPLICATED = 'PARTICIPANT_DUPLICATED_IN_STRUCTURE';

const score = {
  matchUpStatus: 'COMPLETED',
  winningSide: 1,
  score: {
    scoreStringSide1: '6-1 6-1',
    scoreStringSide2: '1-6 1-6',
    sets: [
      { setNumber: 1, side1Score: 6, side2Score: 1, winningSide: 1 },
      { setNumber: 2, side1Score: 6, side2Score: 1, winningSide: 1 },
    ],
  },
};

const matchUps = (drawId: string) => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;

/** scores every ready matchUp of the first structure and advances each round the director must, `rounds` times */
function advanced(drawType: string, drawSize: number, rounds: number) {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType, drawSize }],
    setState: true,
    nonRandom: 1,
  });
  const structureId = tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0].structureId;
  let advancements = 0;
  for (let pass = 0; pass < 10 && advancements < rounds; pass++) {
    const ready = matchUps(drawId).filter(
      (matchUp) =>
        matchUp.structureId === structureId &&
        !matchUp.winningSide &&
        matchUp.sides?.length === 2 &&
        matchUp.sides.every((side) => side.participantId),
    );
    for (const matchUp of ready)
      expect(
        tournamentEngine.setMatchUpStatus({ drawId, matchUpId: matchUp.matchUpId, outcome: score }).success,
      ).toEqual(true);
    const pending = tournamentEngine
      .getLuckyDrawRoundStatus({ drawId, structureId })
      .rounds?.find((candidate) => candidate.needsLuckySelection && candidate.eligibleLosers?.length);
    if (!ready.length && !pending) break;
    if (pending) {
      const result = tournamentEngine.luckyDrawAdvancement({
        participantId: pending.eligibleLosers[0].participantId,
        roundNumber: pending.roundNumber,
        structureId,
        drawId,
      });
      expect(result.success).toEqual(true);
      advancements += 1;
    }
  }
  expect(advancements).toEqual(rounds);
  const drawDefinition = structuredClone(tournamentEngine.getEvent({ drawId }).drawDefinition);
  return { drawId, structureId, drawDefinition, matchUps: matchUps(drawId) };
}

const duplicates = ({ matchUps, drawDefinition }) =>
  getInvariantViolations({ matchUps, drawDefinition }).filter((violation) => violation.rule === DUPLICATED);

/** the structure's participants holding more than one seat, with their seats in ascending order */
function doubleSeated(structure: any) {
  const seats = new Map<string, any[]>();
  for (const assignment of [...structure.positionAssignments].sort((a, b) => a.drawPosition - b.drawPosition))
    if (assignment.participantId)
      seats.set(assignment.participantId, [...(seats.get(assignment.participantId) ?? []), assignment]);
  return [...seats.entries()].filter(([, held]) => held.length > 1);
}

describe('the seats luckyDrawAdvancement creates are not duplicates', () => {
  for (const [drawType, drawSize, rounds] of [
    [ADAPTIVE, 12, 1],
    [LUCKY_DRAW, 11, 1],
    [LUCKY_DRAW, 22, 2],
  ] as const)
    it(`${drawType} ${drawSize}, ${rounds} round(s) advanced`, () => {
      const draw = advanced(drawType, drawSize, rounds);
      const structure = draw.drawDefinition.structures[0];
      // the shape is there to be exempted: participants holding a second, advancement seat
      expect(doubleSeated(structure).length).toBeGreaterThan(0);
      expect(duplicates(draw)).toEqual([]);
    });
});

describe('any other second seat is still reported', () => {
  it('a seat no matchUp plays', () => {
    const draw = advanced(ADAPTIVE, 12, 1);
    const structure = draw.drawDefinition.structures[0];
    const [participantId] = doubleSeated(structure)[0];
    const drawPosition = Math.max(...structure.positionAssignments.map((assignment) => assignment.drawPosition)) + 1;
    structure.positionAssignments.push({ drawPosition, participantId });
    expect(duplicates(draw).length).toEqual(1);
  });

  it('two first-round seats', () => {
    const draw = advanced(ADAPTIVE, 12, 1);
    const structure = draw.drawDefinition.structures[0];
    const roundOne = draw.matchUps.find(
      (matchUp) => matchUp.structureId === structure.structureId && matchUp.roundNumber === 1,
    );
    const [first, second] = roundOne.drawPositions.map((drawPosition) =>
      structure.positionAssignments.find((assignment) => assignment.drawPosition === drawPosition),
    );
    second.participantId = first.participantId;
    expect(duplicates(draw).length).toBeGreaterThan(0);
  });

  it('an advancement seat held by a loser who is not the lucky loser', () => {
    const draw = advanced(ADAPTIVE, 12, 1);
    const structure = draw.drawDefinition.structures[0];
    const luckyLosers = new Set(
      structure.positionAssignments
        .filter((assignment) => assignment.extensions?.length)
        .map((assignment) => assignment.participantId),
    );
    // a winner's advancement seat, and the participant they beat in round 2, who did not advance
    const candidates = doubleSeated(structure).map(([participantId, held]) => {
      const source = draw.matchUps.find(
        (matchUp) =>
          matchUp.structureId === structure.structureId &&
          matchUp.roundNumber === 2 &&
          matchUp.sides.some((side) => side.participantId === participantId),
      );
      const loser = source?.sides.find((side) => side.sideNumber !== source.winningSide)?.participantId;
      return { winnerSeat: held[1], loser };
    });
    const planted = candidates.find(
      (candidate) => !candidate.winnerSeat.extensions?.length && candidate.loser && !luckyLosers.has(candidate.loser),
    );
    expect(planted).toBeDefined();
    if (planted) planted.winnerSeat.participantId = planted.loser;
    expect(duplicates(draw).length).toEqual(1);
  });

  it("a lucky loser's seat without its luckyAdvancement extension", () => {
    const draw = advanced(ADAPTIVE, 12, 1);
    const structure = draw.drawDefinition.structures[0];
    const luckySeat = structure.positionAssignments.find((assignment) => assignment.extensions?.length);
    expect(luckySeat.extensions[0].name).toEqual('luckyAdvancement');
    delete luckySeat.extensions;
    expect(duplicates(draw).length).toEqual(1);
  });

  it('the same shape outside a lucky-based draw', () => {
    const draw = advanced(ADAPTIVE, 12, 1);
    expect(duplicates(draw)).toEqual([]);
    draw.drawDefinition.drawType = SINGLE_ELIMINATION;
    expect(duplicates(draw).length).toBeGreaterThan(0);
  });
});
