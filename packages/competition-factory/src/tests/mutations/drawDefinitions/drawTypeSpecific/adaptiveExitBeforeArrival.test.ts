import { checkDoUndoIdentity, checkLoserSeatsDerived } from '@Tests/testHarness/exitPropagation/properties';
import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { ADAPTIVE, COMPASS } from '@Constants/drawDefinitionConstants';
import { DEFAULTED, WALKOVER } from '@Constants/matchUpStatusConstants';

// An ADAPTIVE draw has a COMPASS topology. A WALKOVER or DEFAULTED recorded in East round 2 before the opponent has
// arrived must end the same as one recorded after: the participant who exited goes to North. Found by randomized
// testing: entered first, North received a BYE instead, which a later clear left behind, and a second such exit in the
// same round was refused with LUCKY_DRAW_BYE_LIMIT.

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
const clear = { matchUpStatus: 'TO_BE_PLAYED', score: { scoreStringSide1: '', scoreStringSide2: '' } };

function generate(drawType: string, drawSize = 8, participantsCount = 7) {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType, drawSize, participantsCount }],
    setState: true,
    nonRandom: 1,
  });
  return drawId;
}

function matchUps(drawId: string) {
  return tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
}

function northSeats(drawId: string) {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const north = drawDefinition.structures.find((structure) => structure.structureName === 'North');
  return north.positionAssignments.map(({ participantId, bye }) => participantId ?? (bye ? 'BYE' : undefined));
}

/** the round 2 matchUp the draw BYE's winner reached, the side holding them, and the round 1 matchUp feeding it */
function waitingMatchUp(drawId: string) {
  const all = matchUps(drawId);
  const roundTwo = all
    .filter((matchUp) => matchUp.structureName === 'East' && matchUp.roundNumber === 2)
    .find((matchUp) => matchUp.sides.some((side) => side.participantId));
  const side = roundTwo.sides.find((side) => side.participantId);
  const feeder = all.find(
    (matchUp) =>
      matchUp.structureName === 'East' &&
      matchUp.roundNumber === 1 &&
      matchUp.winnerMatchUpId === roundTwo.matchUpId &&
      matchUp.matchUpStatus !== 'BYE',
  );
  return { roundTwo, side, feeder };
}

function clean(drawId: string) {
  expect(tournamentEngine.getDrawInconsistencies({ drawId }).inconsistencies ?? []).toEqual([]);
  expect(tournamentEngine.getStructureInconsistencies({ drawId }).inconsistencies ?? []).toEqual([]);
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  expect(getInvariantViolations({ matchUps: matchUps(drawId), drawDefinition })).toEqual([]);
  expect(checkLoserSeatsDerived(drawId)).toEqual([]);
}

/** the exit against the waiting side and the opponent's arrival, in the given order: both succeed */
function exitAndArrive({ drawId, matchUpId, side, feederId, matchUpStatus, order }) {
  const exit = () =>
    tournamentEngine.setMatchUpStatus({
      outcome: { matchUpStatus, winningSide: 3 - side.sideNumber },
      matchUpId,
      drawId,
    });
  const arrive = () => tournamentEngine.setMatchUpStatus({ drawId, matchUpId: feederId, outcome: score });
  const results = order === 'exit first' ? [exit(), arrive()] : [arrive(), exit()];
  for (const result of results) expect(result.success).toEqual(true);
}

describe('an exit recorded before the opponent arrives sends the exiting participant on', () => {
  for (const drawType of [ADAPTIVE, COMPASS])
    for (const matchUpStatus of [WALKOVER, DEFAULTED])
      for (const order of ['exit first', 'arrival first'])
        it(`${drawType} ${matchUpStatus}, ${order}`, () => {
          const drawId = generate(drawType);
          const { roundTwo, side, feeder } = waitingMatchUp(drawId);
          exitAndArrive({
            drawId,
            matchUpId: roundTwo.matchUpId,
            side,
            feederId: feeder.matchUpId,
            matchUpStatus,
            order,
          });

          expect(northSeats(drawId)).toEqual([side.participantId, undefined]);
          clean(drawId);
        });

  it('ADAPTIVE: clearing the exit leaves no BYE behind', () => {
    const drawId = generate(ADAPTIVE);
    const { roundTwo, side, feeder } = waitingMatchUp(drawId);
    const outcome = { matchUpStatus: WALKOVER, winningSide: 3 - side.sideNumber };
    expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId: roundTwo.matchUpId, outcome }).success).toEqual(true);
    expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId: feeder.matchUpId, outcome: score }).success).toEqual(
      true,
    );
    expect(
      tournamentEngine.setMatchUpStatus({ drawId, matchUpId: roundTwo.matchUpId, outcome: clear }).success,
    ).toEqual(true);
    expect(northSeats(drawId)).toEqual([undefined, undefined]);
    clean(drawId);
  });

  it('ADAPTIVE: both round 2 exits recorded first can be scored, and the round trip of a score is clean', () => {
    const drawId = generate(ADAPTIVE);
    const all = matchUps(drawId).filter((matchUp) => matchUp.structureName === 'East');
    const roundOne = all.filter((matchUp) => matchUp.roundNumber === 1 && matchUp.matchUpStatus !== 'BYE');
    const roundTwo = all.filter((matchUp) => matchUp.roundNumber === 2);

    // the BYE winner's round 2 matchUp: exit them, then bring their opponent in
    const first = waitingMatchUp(drawId);
    const exitFirst = { matchUpStatus: DEFAULTED, winningSide: 3 - first.side.sideNumber };
    expect(
      tournamentEngine.setMatchUpStatus({ drawId, matchUpId: first.roundTwo.matchUpId, outcome: exitFirst }).success,
    ).toEqual(true);
    expect(
      tournamentEngine.setMatchUpStatus({ drawId, matchUpId: first.feeder.matchUpId, outcome: score }).success,
    ).toEqual(true);

    // the other round 2 matchUp: one feeder scored, its winner exits, then the other feeder is scored
    const other = roundTwo.find((matchUp) => matchUp.matchUpId !== first.roundTwo.matchUpId);
    const [feederA, feederB] = roundOne.filter((matchUp) => matchUp.winnerMatchUpId === other.matchUpId);
    expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId: feederA.matchUpId, outcome: score }).success).toEqual(
      true,
    );
    const waiting = matchUps(drawId).find((matchUp) => matchUp.matchUpId === other.matchUpId);
    const present = waiting.sides.find((side) => side.participantId);
    const exitSecond = { matchUpStatus: DEFAULTED, winningSide: 3 - present.sideNumber };
    expect(
      tournamentEngine.setMatchUpStatus({ drawId, matchUpId: other.matchUpId, outcome: exitSecond }).success,
    ).toEqual(true);
    const { matchUpId, drawPositions } = matchUps(drawId).find((matchUp) => matchUp.matchUpId === feederB.matchUpId);
    expect(drawPositions.length).toEqual(2);
    const before = structuredClone(tournamentEngine.getTournament().tournamentRecord);
    expect(checkDoUndoIdentity({ drawId, matchUpId, outcome: score } as any)).toEqual([]);
    tournamentEngine.setState(before);
    const result = tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome: score });
    expect(result.error).toBeUndefined();
    expect(result.success).toEqual(true);
    expect(northSeats(drawId).filter((seat) => seat && seat !== 'BYE').length).toEqual(2);
    clean(drawId);
  });

  // A PRE-FEED ROUND (odd matchUp count) can have a LOSER link: ADAPTIVE 12 has East round 2 of 3 matchUps, whose losers
  // but one go to North. Neither its winners nor its losers move when a matchUp is decided; the director's
  // `luckyDrawAdvancement` moves the round once it is complete. So an exit recorded first leaves North empty until then,
  // exactly as one recorded after the arrival, and no BYE is placed for it.
  for (const matchUpStatus of [WALKOVER, DEFAULTED])
    for (const order of ['exit first', 'arrival first'])
      it(`ADAPTIVE pre-feed round: ${matchUpStatus}, ${order}`, () => {
        const drawId = generate(ADAPTIVE, 12, 12);
        const east = (roundNumber: number) =>
          matchUps(drawId).filter((matchUp) => matchUp.structureName === 'East' && matchUp.roundNumber === roundNumber);
        const roundTwo = east(2).find((matchUp) => matchUp.roundPosition === 1);
        const [feederA, feederB] = east(1).filter((matchUp) => matchUp.winnerMatchUpId === roundTwo.matchUpId);
        expect(
          tournamentEngine.setMatchUpStatus({ drawId, matchUpId: feederA.matchUpId, outcome: score }).success,
        ).toEqual(true);
        const side = matchUps(drawId)
          .find((matchUp) => matchUp.matchUpId === roundTwo.matchUpId)
          .sides.find((candidate) => candidate.participantId);
        exitAndArrive({
          drawId,
          matchUpId: roundTwo.matchUpId,
          side,
          feederId: feederB.matchUpId,
          matchUpStatus,
          order,
        });

        expect(northSeats(drawId)).toEqual([undefined, undefined]);
        clean(drawId);

        // the rest of the round, then the director moves it on
        for (const roundNumber of [1, 2])
          for (const matchUp of east(roundNumber).filter(
            (candidate) => !candidate.winningSide && candidate.sides.every((s) => s.participantId),
          ))
            expect(
              tournamentEngine.setMatchUpStatus({ drawId, matchUpId: matchUp.matchUpId, outcome: score }).success,
            ).toEqual(true);
        const structureId = tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0].structureId;
        const round = tournamentEngine
          .getLuckyDrawRoundStatus({ drawId, structureId })
          .rounds.find((candidate) => candidate.roundNumber === 2);
        expect(round.needsLuckySelection).toEqual(true);
        const eligible = round.eligibleLosers.map(({ participantId }) => participantId);
        expect(eligible).toContain(side.participantId);
        const luckyLoser = eligible.find((participantId) => participantId !== side.participantId);
        const advanced = tournamentEngine.luckyDrawAdvancement({
          drawId,
          structureId,
          roundNumber: 2,
          participantId: luckyLoser,
        });
        expect(advanced.success).toEqual(true);

        // the participant who exited is one of the two losers North receives, and North holds no BYE
        const north = northSeats(drawId);
        expect(north).toContain(side.participantId);
        expect(north.every((seat) => seat && seat !== 'BYE')).toEqual(true);
        // `getInvariantViolations` is not asked here: advancement gives each advancing participant a second, virtual
        // drawPosition in East, which its PARTICIPANT_DUPLICATED_IN_STRUCTURE rule reads as a duplicate in every lucky draw
        expect(tournamentEngine.getDrawInconsistencies({ drawId }).inconsistencies ?? []).toEqual([]);
        expect(tournamentEngine.getStructureInconsistencies({ drawId }).inconsistencies ?? []).toEqual([]);
        expect(checkLoserSeatsDerived(drawId)).toEqual([]);
      });
});
