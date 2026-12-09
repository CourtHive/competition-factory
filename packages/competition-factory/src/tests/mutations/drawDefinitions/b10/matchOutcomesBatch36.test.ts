import { getAffectedTargetStructureIds } from '@Mutate/drawDefinitions/matchUpGovernor/getAffectedTargetStructureIds';
import { scoreAssignmentRefusal } from '@Mutate/drawDefinitions/matchUpGovernor/attemptToModifyScore';
import { getExitWinningSide } from '@Mutate/drawDefinitions/matchUpGovernor/getExitWinningSide';
import { removeDoubleExit } from '@Mutate/drawDefinitions/matchUpGovernor/removeDoubleExit';
import { replaceQualifier } from '@Mutate/drawDefinitions/matchUpGovernor/replaceQualifier';
import { placeQualifier } from '@Mutate/drawDefinitions/matchUpGovernor/placeQualifier';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { positionTargets } from '@Query/matchUp/positionTargets';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { createSeededRandom, withRandomSource } from '@Tools/prng';
import { describe, expect, it } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';

// constants
import { POLICY_TYPE_PROGRESSION, POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { COMPLETED, IN_PROGRESS, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import {
  DUPLICATE_VALUE,
  MATCHUP_NOT_FOUND,
  MISSING_ASSIGNMENTS,
  MISSING_PARTICIPANT_ID,
} from '@Constants/errorConditionConstants';
import {
  DRAW,
  FIRST_MATCH_LOSER_CONSOLATION,
  MAIN,
  PLAY_OFF,
  QUALIFYING,
  ROUND_ROBIN_WITH_PLAYOFF,
} from '@Constants/drawDefinitionConstants';

function storedDrawDefinition(drawId: string) {
  const record = tournamentEngine.getTournament().tournamentRecord;
  const drawDefinition = record.events
    .flatMap((e: any) => e.drawDefinitions ?? [])
    .find((d: any) => d.drawId === drawId);
  return { record, drawDefinition };
}

function editStoredDraw(drawId: string, edit: (drawDefinition: any) => void) {
  const { record, drawDefinition } = storedDrawDefinition(drawId);
  edit(drawDefinition);
  tournamentEngine.setState(record);
}

function scoreOutcome(scoreString: string, winningSide: number) {
  return mocksEngine.generateOutcomeFromScoreString({ scoreString, winningSide }).outcome;
}

describe('delegated outcome side strings', () => {
  it('stores each side its own perspective when side two wins', () => {
    const {
      drawIds: [drawId],
      tournamentRecord,
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8 }] });
    const {
      matchUps: [{ matchUpId }],
    } = tournamentEngine.setState(tournamentRecord).allDrawMatchUps({ drawId });

    const outcome = {
      winningSide: 2,
      score: {
        sets: [
          { setNumber: 1, side1Score: 1, side2Score: 6, winningSide: 2 },
          { setNumber: 2, side1Score: 2, side2Score: 6, winningSide: 2 },
        ],
      },
    };
    let result: any = tournamentEngine.setDelegatedOutcome({ matchUpId, outcome, drawId });
    expect(result.success).toEqual(true);

    const matchUp = tournamentEngine
      .allDrawMatchUps({ inContext: true, drawId })
      .matchUps.find((m: any) => m.matchUpId === matchUpId);
    const delegatedOutcome = matchUp.delegatedOutcome ?? matchUp._delegatedOutcome;
    expect(delegatedOutcome.score.scoreStringSide1).toEqual('1-6 2-6');
    expect(delegatedOutcome.score.scoreStringSide2).toEqual('6-1 6-2');
  });
});

describe('automatic qualifier placement', () => {
  function setupQualifying({ qualifyingPositions = 1, qualifyingDrawSize = 4 } = {}) {
    const result = mocksEngine.generateTournamentRecord({
      drawProfiles: [
        {
          drawSize: 16,
          qualifyingProfiles: [
            { roundTarget: 1, structureProfiles: [{ drawSize: qualifyingDrawSize, qualifyingPositions }] },
          ],
        },
      ],
      setState: true,
    });
    const drawId = result.drawIds[0];
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const qualifying = drawDefinition.structures.find(({ stage }) => stage === QUALIFYING);
    const main = drawDefinition.structures.find(({ stage }) => stage === MAIN);
    return { drawId, qualifying, main };
  }

  function drawMatchUps(drawId: string) {
    return tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
  }

  function qualifierSeatsOpen(drawId: string, structureId: string) {
    return drawMatchUps(drawId)
      .filter((m: any) => m.structureId === structureId && m.roundNumber === 1)
      .flatMap((m: any) => m.sides ?? [])
      .filter((side: any) => side.qualifier && !side.participantId).length;
  }

  it('refuses an unidentified qualifying winner and leaves the reserved seat and the record unchanged', () => {
    const { drawId, qualifying, main } = setupQualifying();
    const final = drawMatchUps(drawId).find(
      (m: any) => m.structureId === qualifying.structureId && m.finishingRound === 1,
    );
    expect(final.sides.every((side: any) => !side.participantId)).toEqual(true);
    const seatsBefore = qualifierSeatsOpen(drawId, main.structureId);
    expect(seatsBefore).toEqual(1);

    let result: any = tournamentEngine.setMatchUpStatus({
      policyDefinitions: {
        [POLICY_TYPE_PROGRESSION]: { autoPlaceQualifiers: true },
        [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false },
      },
      outcome: scoreOutcome('6-2 6-2', 1),
      matchUpId: final.matchUpId,
      drawId,
    });
    expect(result.qualifierPlaced).toBeUndefined();
    expect(result.error).toEqual(MISSING_PARTICIPANT_ID);

    const after = drawMatchUps(drawId).find((m: any) => m.matchUpId === final.matchUpId);
    expect(after.matchUpStatus).toEqual(TO_BE_PLAYED);
    expect(after.winningSide).toBeUndefined();
    expect(qualifierSeatsOpen(drawId, main.structureId)).toEqual(seatsBefore);
  });

  function placeWithOneReservedMatchStarted(seed: number) {
    const { drawId, qualifying, main } = setupQualifying({ qualifyingPositions: 2, qualifyingDrawSize: 8 });
    const reserved = drawMatchUps(drawId).filter(
      (m: any) =>
        m.structureId === main.structureId &&
        m.roundNumber === 1 &&
        m.sides.some((side: any) => side.qualifier && !side.participantId),
    );
    expect(reserved.length).toEqual(2);
    editStoredDraw(drawId, (drawDefinition) => {
      const stored = drawDefinition.structures
        .find((s: any) => s.structureId === main.structureId)
        .matchUps.find((m: any) => m.matchUpId === reserved[0].matchUpId);
      stored.matchUpStatus = IN_PROGRESS;
    });

    // play the qualifying structure up to its finals
    for (;;) {
      const ready = drawMatchUps(drawId).filter(
        (m: any) => m.structureId === qualifying.structureId && m.readyToScore && m.finishingRound !== 1,
      );
      if (!ready.length) break;
      for (const m of ready) {
        const result: any = tournamentEngine.setMatchUpStatus({
          outcome: scoreOutcome('6-1 6-1', 1),
          matchUpId: m.matchUpId,
          drawId,
        });
        expect(result.success).toEqual(true);
      }
    }
    const final = drawMatchUps(drawId).find(
      (m: any) => m.structureId === qualifying.structureId && m.finishingRound === 1 && m.readyToScore,
    );
    const winnerId = final.sides.find((side: any) => side.sideNumber === 1).participantId;

    const result: any = withRandomSource(createSeededRandom(seed), () =>
      tournamentEngine.setMatchUpStatus({
        policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { autoPlaceQualifiers: true } },
        outcome: scoreOutcome('6-2 6-2', 1),
        matchUpId: final.matchUpId,
        drawId,
      }),
    );
    const placedIn = drawMatchUps(drawId).find(
      (m: any) => m.structureId === main.structureId && m.sides.some((side: any) => side.participantId === winnerId),
    );
    return { result, placedIn: placedIn?.matchUpId, openSeat: reserved[1].matchUpId };
  }

  it('places the qualifier in the open seat when the other reserved match has started', () => {
    // the pick among reserved matches is random: every draw must land in the open seat
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const { result, placedIn, openSeat } = placeWithOneReservedMatchStarted(seed);
      expect(result.success, `seed ${seed}`).toEqual(true);
      expect(result.qualifierPlaced, `seed ${seed}`).toEqual(true);
      expect(placedIn, `seed ${seed}`).toEqual(openSeat);
    }
  });

  it('skips a main-draw candidate without hydrated sides', () => {
    const params = {
      inContextDrawMatchUps: [{ structureId: 'main', roundNumber: 1, matchUpId: 'm1', matchUpStatus: TO_BE_PLAYED }],
      inContextMatchUp: { sides: [{ sideNumber: 1, participantId: 'p1' }] },
      drawDefinition: { structures: [] },
      winningSide: 1,
      targetData: {
        targetLinks: { winnerTargetLink: { target: { feedProfile: DRAW, structureId: 'main', roundNumber: 1 } } },
      },
    };
    let result: any;
    // a partial outcome context: only the fields this branch reads
    expect(() => (result = placeQualifier(params as unknown as Parameters<typeof placeQualifier>[0]))).not.toThrow();
    expect(result.success).toEqual(true);
    expect(result.qualifierPlaced).toBeUndefined();
  });
});

describe('qualifier replacement', () => {
  const target = { feedProfile: DRAW, structureId: 'main', roundNumber: 1 };

  it('refuses when the previous winner has no corresponding side', () => {
    const params = {
      inContextDrawMatchUps: [],
      inContextMatchUp: { sides: [{ sideNumber: 2, participantId: 'p2' }] },
      drawDefinition: { structures: [] },
      winningSide: 2,
      targetData: { targetLinks: { winnerTargetLink: { target } } },
    };
    let result: any;
    // a partial outcome context: only the fields this branch reads
    expect(
      () => (result = replaceQualifier(params as unknown as Parameters<typeof replaceQualifier>[0])),
    ).not.toThrow();
    expect(result.error).toEqual(MISSING_PARTICIPANT_ID);
  });

  it('skips a main-draw candidate without hydrated sides', () => {
    const params = {
      inContextDrawMatchUps: [{ structureId: 'main', roundNumber: 1, matchUpId: 'm1', matchUpStatus: TO_BE_PLAYED }],
      inContextMatchUp: {
        sides: [
          { sideNumber: 1, participantId: 'p1' },
          { sideNumber: 2, participantId: 'p2' },
        ],
      },
      drawDefinition: { structures: [] },
      winningSide: 2,
      targetData: { targetLinks: { winnerTargetLink: { target } } },
    };
    let result: any;
    // a partial outcome context: only the fields this branch reads
    expect(
      () => (result = replaceQualifier(params as unknown as Parameters<typeof replaceQualifier>[0])),
    ).not.toThrow();
    expect(result.success).toEqual(true);
    expect(result.qualifierReplaced).toBeUndefined();
  });
});

describe('order of finish', () => {
  function setupCompletedRound() {
    const {
      drawIds: [drawId],
      tournamentRecord,
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 8 }],
      completeAllMatchUps: true,
    });
    tournamentEngine.setState(tournamentRecord);
    const firstRound = tournamentEngine
      .allDrawMatchUps({ drawId, inContext: true })
      .matchUps.filter((m: any) => m.roundNumber === 1 && m.matchUpStatus === COMPLETED);
    return { drawId, firstRound };
  }

  function storedOrders(drawId: string) {
    return Object.fromEntries(
      tournamentEngine
        .allDrawMatchUps({ drawId })
        .matchUps.filter((m: any) => m.roundNumber === 1)
        .map((m: any) => [m.matchUpId, m.orderOfFinish]),
    );
  }

  it('refuses two finishing orders for the same matchUp', () => {
    const { drawId, firstRound } = setupCompletedRound();
    const [a, b] = firstRound.map((m: any) => m.matchUpId);
    const before = storedOrders(drawId);

    let result: any = tournamentEngine.setOrderOfFinish({
      finishingOrder: [
        { matchUpId: a, orderOfFinish: 1 },
        { matchUpId: a, orderOfFinish: 2 },
        { matchUpId: b, orderOfFinish: 3 },
      ],
      drawId,
    });
    expect(result.error).toEqual(DUPLICATE_VALUE);
    expect(storedOrders(drawId)).toEqual(before);
  });

  it('refuses a repeated matchUp whose second order is undefined', () => {
    const { drawId, firstRound } = setupCompletedRound();
    const [a] = firstRound.map((m: any) => m.matchUpId);
    const before = storedOrders(drawId);

    let result: any = tournamentEngine.setOrderOfFinish({
      finishingOrder: [
        { matchUpId: a, orderOfFinish: 1 },
        { matchUpId: a, orderOfFinish: undefined },
      ],
      drawId,
    });
    expect(result.error).toEqual(DUPLICATE_VALUE);
    expect(storedOrders(drawId)).toEqual(before);
  });
});

describe('exit winning side', () => {
  // only what the side derivation reads of a matchUp in context
  const target = {
    matchUpId: 'target',
    structureId: 's',
    sides: [
      { sideNumber: 1, drawPosition: 1 },
      { sideNumber: 2, drawPosition: 3 },
    ],
  } as HydratedMatchUp;
  const feederA = {
    matchUpId: 'a',
    structureId: 's',
    winnerMatchUpId: 'target',
    drawPositions: [1, 2],
  } as HydratedMatchUp;
  const feederB = {
    matchUpId: 'b',
    structureId: 's',
    winnerMatchUpId: 'target',
    drawPositions: [3, 4],
  } as HydratedMatchUp;

  it('does not depend on the order of feeders that carry no roundPosition', () => {
    const forward = getExitWinningSide({
      inContextDrawMatchUps: [target, feederA, feederB],
      drawPosition: 1,
      matchUpId: 'target',
    });
    const reversed = getExitWinningSide({
      inContextDrawMatchUps: [target, feederB, feederA],
      drawPosition: 1,
      matchUpId: 'target',
    });
    // feeders in the target's own structure follow their drawPositions: drawPosition 1 is side 1
    expect(forward).toEqual(1);
    expect(reversed).toEqual(forward);
  });

  it('names no side for an unknown target', () => {
    let result: any = 'unset';
    expect(
      () => (result = getExitWinningSide({ inContextDrawMatchUps: [feederA], drawPosition: 1, matchUpId: 'unknown' })),
    ).not.toThrow();
    expect(result).toBeUndefined();
  });
});

describe('scoring guard without assigned draw positions', () => {
  // an elimination structure (not ad hoc) holding no position assignments
  const eliminationStructure: any = { structureId: 's', matchUps: [{ roundPosition: 1, drawPositions: [1, 2] }] };

  // the public path refuses these earlier (`checkParticipants`); the guard is asked directly
  it('refuses a completed score when the hydrated matchUp has no sides', () => {
    const refusal: any = scoreAssignmentRefusal({
      structure: eliminationStructure,
      matchUp: { matchUpId: 'm' } as any,
      inContextMatchUp: { matchUpId: 'm', sides: [] } as any,
      matchUpStatus: COMPLETED,
    });
    expect(refusal?.error).toEqual(MISSING_ASSIGNMENTS);
  });

  it('refuses a completed score with a single occupied side', () => {
    const refusal: any = scoreAssignmentRefusal({
      structure: eliminationStructure,
      matchUp: { matchUpId: 'm' } as any,
      inContextMatchUp: { matchUpId: 'm', sides: [{ sideNumber: 1, participantId: 'p1' }] } as any,
      matchUpStatus: COMPLETED,
    });
    expect(refusal?.error).toEqual(MISSING_ASSIGNMENTS);
  });
});

describe('win-ratio targets of a completed round robin', () => {
  it('reports the playoff structure, not the round robin container', () => {
    const {
      drawIds: [drawId],
      tournamentRecord,
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [
        {
          drawType: ROUND_ROBIN_WITH_PLAYOFF,
          drawSize: 8,
          structureOptions: { groupSize: 4, playoffGroups: [{ finishingPositions: [1], structureName: 'Gold' }] },
        },
      ],
      completeAllMatchUps: true,
    });
    tournamentEngine.setState(tournamentRecord);
    const { drawDefinition } = storedDrawDefinition(drawId);
    const container = drawDefinition.structures.find((s: any) => s.stage === MAIN && s.structures);
    const playoff = drawDefinition.structures.find((s: any) => s.stage === PLAY_OFF);
    const group = container.structures[0];
    const matchUp = group.matchUps[0];

    const { structureIds } = getAffectedTargetStructureIds({ drawDefinition, structure: group, matchUp });
    expect(structureIds).toEqual([playoff.structureId]);
  });
});

describe('double-exit unwind', () => {
  it('refuses when the loser target is absent from the hydrated draw, leaving the draw unchanged', () => {
    const {
      drawIds: [drawId],
      tournamentRecord,
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 8 }],
    });
    tournamentEngine.setState(tournamentRecord);
    const source = tournamentEngine
      .allDrawMatchUps({ drawId, inContext: true })
      .matchUps.find((m: any) => m.stage === MAIN && m.roundNumber === 1 && m.roundPosition === 1);
    let result: any = tournamentEngine.setMatchUpStatus({
      outcome: { matchUpStatus: 'DOUBLE_WALKOVER' },
      matchUpId: source.matchUpId,
      drawId,
    });
    expect(result.success).toEqual(true);

    const { drawDefinition } = storedDrawDefinition(drawId);
    const all = getAllDrawMatchUps({ drawDefinition, inContext: true }).matchUps ?? [];
    const matchUp = all.find((m: any) => m.matchUpId === source.matchUpId);
    const targetData = positionTargets({ inContextDrawMatchUps: all, drawDefinition, matchUpId: source.matchUpId });
    const loserMatchUpId = targetData.targetMatchUps?.loserMatchUp?.matchUpId;
    expect(loserMatchUpId).toBeDefined();
    const inContextDrawMatchUps = all.filter((m: any) => m.matchUpId !== loserMatchUpId);
    const before = structuredClone(drawDefinition);

    let unwound: any;
    expect(
      () =>
        (unwound = removeDoubleExit({
          matchUpsMap: getMatchUpsMap({ drawDefinition }),
          inContextDrawMatchUps,
          drawDefinition,
          targetData,
          matchUp,
          // a partial context read before the loser target is reached: no structure, targets as read
        } as unknown as Parameters<typeof removeDoubleExit>[0])),
    ).not.toThrow();
    expect(unwound.error).toEqual(MATCHUP_NOT_FOUND);
    expect(drawDefinition).toEqual(before);
  });
});
