import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { ensuredDualSides } from '@Mutate/matchUps/lineUps/ensureSideLineUps';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants and types
import { COMPLETED, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { LineUp } from '@Types/factoryTypes';
import { DOUBLES } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';

/**
 * A semifinal corrected after the final was scored sends another team into the final, on the side the departed team's
 * drawPosition is still stored on. The arrived team keeps the line-up written there, whether it was carried on with them
 * or set by `applyLineUps`, and every line of the final can be scored.
 *
 * Line-ups are set with `applyLineUps` alone, so the draw stores none for a team to fall back to.
 */
const drawId = 'corrected-semifinal';
const CLEARED = { matchUpStatus: TO_BE_PLAYED, winningSide: undefined, score: undefined };

const dualAt = (roundNumber: number, roundPosition: number): any =>
  tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps?.find((m) => m.tieMatchUps && m.roundNumber === roundNumber && m.roundPosition === roundPosition);

function lineUpOf(dual: any, sideNumber: number): LineUp {
  const { participant } = dual.sides.find((side) => side.sideNumber === sideNumber);
  const assignments: Record<string, { collectionPosition: number; collectionId: string }[]> = {};
  for (const { collectionId, collectionPosition, matchUpType } of dual.tieMatchUps) {
    const ids: string[] = participant.individualParticipantIds;
    const players = matchUpType === DOUBLES ? ids.slice(0, 2) : [ids[collectionPosition - 1]];
    for (const id of players) (assignments[id] ??= []).push({ collectionId, collectionPosition });
  }
  return Object.entries(assignments).map(([participantId, collectionAssignments]) => ({
    collectionAssignments,
    participantId,
  }));
}

const applyTo = (dual: any) =>
  expect(
    tournamentEngine.applyLineUps({
      lineUps: [lineUpOf(dual, 1), lineUpOf(dual, 2)],
      matchUpId: dual.matchUpId,
      drawId,
    }).success,
  ).toEqual(true);

function scoreLines(dual: any, outcome: Record<string, unknown>) {
  for (const { matchUpId } of dual.tieMatchUps)
    expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome })).toMatchObject({ success: true });
}

/** every dual scored line by line, the final cleared, and the semifinal at `roundPosition` won by its other team */
function correctSemifinal(roundPosition: number) {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      { drawId, drawSize: 4, eventType: TEAM, tieFormat: resolveTieFormat(tieFormatConstants.DOMINANT_DUO) },
    ],
    setState: true,
    nonRandom: 1,
  });
  for (const [roundNumber, position] of [
    [1, 1],
    [1, 2],
    [2, 1],
  ]) {
    applyTo(dualAt(roundNumber, position));
    scoreLines(dualAt(roundNumber, position), { winningSide: 1 });
  }
  expect(dualAt(2, 1)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });

  scoreLines(dualAt(2, 1), CLEARED);
  scoreLines(dualAt(1, roundPosition), { winningSide: 2 });

  const semifinal = dualAt(1, roundPosition);
  const arrived = semifinal.sides[1].participantId;
  // CONTROL: the other team won, and stands on the side of the final the departed team held
  expect(semifinal.winningSide).toEqual(2);
  expect(dualAt(2, 1).sides[roundPosition - 1].participantId).toEqual(arrived);
}

const playersOf = (dual: any) =>
  dual.sides.map(({ lineUp }) => lineUp?.map(({ participantId }) => participantId).sort());

describe('a final scored again after a semifinal is corrected', () => {
  it.each([
    [1, 'the line-ups applied again', true],
    [2, 'the line-ups applied again', true],
    [1, 'the line-up carried on with the winner', false],
    [2, 'the line-up carried on with the winner', false],
  ])('semifinal %i corrected, %s', (roundPosition, _, appliesAgain) => {
    correctSemifinal(roundPosition);
    if (appliesAgain) applyTo(dualAt(2, 1));

    const final = dualAt(2, 1);
    const expected = [1, 2].map((side) =>
      lineUpOf(final, side)
        .map(({ participantId }) => participantId)
        .sort(),
    );
    expect(playersOf(final)).toEqual(expected);

    scoreLines(final, { winningSide: 2 });
    expect(dualAt(2, 1)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2 });
    expect(playersOf(dualAt(2, 1))).toEqual(expected);
  });
});

describe('a stored side whose drawPosition nobody in the dual holds', () => {
  const held = (participantId: string) => [{ participantId, collectionAssignments: [] }];
  const contextSides: any[] = [
    { sideNumber: 1, drawPosition: 2, participantId: 'team2' },
    { sideNumber: 2, drawPosition: 3, participantId: 'team3' },
  ];
  const lineUps = { team1: held('player1'), team2: held('player2'), team3: held('player3') };
  const ensured = (rawSides: any[]) =>
    ensuredDualSides({ contextSides, rawSides, lineUps })?.map(({ drawPosition, lineUp }) => [
      drawPosition,
      lineUp?.[0].participantId,
    ]);

  it('is the arrived team’s, and keeps the line-up written there', () => {
    const rawSides = [
      { sideNumber: 1, drawPosition: 1, lineUp: held('substitute2') },
      { sideNumber: 2, drawPosition: 3, lineUp: held('substitute3') },
    ];
    expect(ensured(rawSides)).toEqual([
      [2, 'substitute2'],
      [3, 'substitute3'],
    ]);
  });

  it('gives the arrived team none of the departed team’s players', () => {
    expect(ensured([{ sideNumber: 1, drawPosition: 1, lineUp: held('player1') }])).toEqual([
      [2, 'player2'],
      [3, 'player3'],
    ]);
  });

  it('is not read by number where its team has moved to the other side', () => {
    expect(ensured([{ sideNumber: 1, drawPosition: 3, lineUp: held('substitute3') }])).toEqual([
      [2, 'player2'],
      [3, 'substitute3'],
    ]);
  });
});
