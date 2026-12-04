import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';
import { STALLED_POSITION } from '@Query/drawDefinition/getStructureInconsistencies';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { DOUBLE_ELIMINATION, MAIN, QUALIFYING, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { EXIT } from '@Constants/matchUpActionConstants';
import {
  ASSIGN_BYE,
  ASSIGN_PARTICIPANT,
  QUALIFYING_PARTICIPANT,
  REMOVE_ASSIGNMENT,
} from '@Constants/positionActionConstants';

/**
 * A SEAT OWED BY ASSIGNMENT IS OWED BY ASSIGNMENT WHEREVER THE CHAIN STARTS.
 *
 * Found by randomized testing: `STALLED_POSITION` reported a participant whose opponent "can never arrive" in draws
 * that were not stuck. Two shapes:
 *
 *  - an exit recorded against the participant opposite an unplaced qualifier's seat awards that seat, and whoever is
 *    placed there takes the walkover and advances. The matchUp is decided, so the walk from unplaced seats did not
 *    start there, and the participant waiting for its winner one round on was reported.
 *  - a DOUBLE_ELIMINATION main structure is the target of the backdraw winner's link into its final, and every
 *    position of a link target was treated as fed by a matchUp. A first-round position emptied by a removal is placed
 *    by a director, and everybody waiting on it was reported.
 *
 * The evidence that these are false positives, rather than stuck draws, is the second half of each case: every open
 * seat is filled through the position actions the draw offers, and the draw plays to a champion with the checker and
 * the invariants clean at every step.
 */

const DRAW_ID = 'd';

const matchUps = (): any[] => tournamentEngine.allDrawMatchUps({ inContext: true, drawId: DRAW_ID }).matchUps ?? [];
const drawDefinitionOf = (): any => tournamentEngine.getEvent({ drawId: DRAW_ID }).drawDefinition;
const occupants = (matchUp: any) => (matchUp.sides ?? []).filter((side: any) => side?.participantId && !side?.bye);
const structureOf = (stage: string): any =>
  drawDefinitionOf().structures.find((structure: any) => structure.stage === stage);
const at = (structureId: string, roundNumber: number, roundPosition: number): any =>
  matchUps().find(
    (matchUp) =>
      matchUp.structureId === structureId &&
      matchUp.roundNumber === roundNumber &&
      matchUp.roundPosition === roundPosition,
  );

function findings(): string[] {
  const drawDefinition = drawDefinitionOf();
  const { inconsistencies = [] } = getDrawInconsistencies({ drawDefinition, drawId: DRAW_ID }) as any;
  const violations = getInvariantViolations({ matchUps: matchUps(), drawDefinition });
  return [
    ...inconsistencies.map((finding: any) => `${finding.issueType}:${finding.matchUpId}`),
    ...violations.map((violation: any) => `${violation.rule}:${violation.matchUpId}`),
  ];
}

const stalled = () => findings().filter((finding) => finding.startsWith(STALLED_POSITION));

/** the randomized-testing fixture: SE 8 with a 4-player qualifying stage producing 2 qualifiers, qualifying played */
function buildQualifyingMain(seed: number) {
  const result: any = mocksEngine.generateTournamentRecord({
    startDate: '2026-04-01',
    endDate: '2026-04-07',
    drawProfiles: [
      {
        qualifyingProfiles: [{ roundTarget: 1, structureProfiles: [{ drawSize: 4, qualifyingPositions: 2 }] }],
        participantsCount: 8 - (seed % 2 ? 1 : 3),
        drawType: SINGLE_ELIMINATION,
        alternatesCount: 2,
        automated: true,
        drawId: DRAW_ID,
        drawSize: 8,
      },
    ],
    nonRandom: seed,
    setState: true,
  });
  expect(result.drawIds).toContain(DRAW_ID);
  for (const matchUp of matchUps().filter((candidate) => candidate.stage === QUALIFYING)) {
    const scored: any = tournamentEngine.setMatchUpStatus({
      matchUpId: matchUp.matchUpId,
      outcome: { winningSide: 1 },
      drawId: DRAW_ID,
    });
    expect(scored.success).toEqual(true);
  }
  expect(findings()).toEqual([]);
}

/** the EXIT the draw offers on a matchUp holding one participant beside an empty seat, recorded as `matchUpStatus` */
function recordOfferedExit(matchUp: any, matchUpStatus: string, emptyDrawPosition: number) {
  // CONTROL: one participant against an unplaced seat
  expect(occupants(matchUp).length).toEqual(1);
  const emptySide = matchUp.sides.find((side: any) => !side.participantId);
  expect(emptySide.drawPosition).toEqual(emptyDrawPosition);

  const { validActions } = tournamentEngine.matchUpActions({ drawId: DRAW_ID, matchUpId: matchUp.matchUpId });
  const exit = validActions.find((action: any) => action.type === EXIT);
  expect(exit, 'EXIT offered').toBeDefined();
  // the EXIT awards the empty seat
  expect(exit.payload.outcome.winningSide).toEqual(emptySide.sideNumber);
  const result: any = tournamentEngine[exit.method]({
    ...exit.payload,
    outcome: { ...exit.payload.outcome, matchUpStatus },
  });
  expect(result.success).toEqual(true);
}

function recordOfferedPositionAction(structureId: string, drawPosition: number, type: string) {
  const { validActions } = tournamentEngine.positionActions({ drawId: DRAW_ID, structureId, drawPosition });
  const action = validActions.find((candidate: any) => candidate.type === type);
  expect(action, `${type} offered at ${drawPosition}`).toBeDefined();
  const result: any = tournamentEngine[action.method](action.payload);
  expect(result.success).toEqual(true);
}

/** fills every open seat of `structureId` through the actions the draw offers, then plays every matchUp out */
function fillAndPlayOut(structureId: string) {
  const structure = drawDefinitionOf().structures.find((candidate: any) => candidate.structureId === structureId);
  const open = structure.positionAssignments.filter((assignment: any) => !assignment.participantId && !assignment.bye);
  expect(open.length).toBeGreaterThan(0);

  for (const { drawPosition } of open) {
    const { validActions } = tournamentEngine.positionActions({ drawId: DRAW_ID, structureId, drawPosition });
    const qualifier = validActions.find((action: any) => action.type === QUALIFYING_PARTICIPANT);
    const assign = validActions.find((action: any) => action.type === ASSIGN_PARTICIPANT);
    const result: any = qualifier?.qualifyingParticipantIds?.length
      ? tournamentEngine[qualifier.method]({
          ...qualifier.payload,
          qualifyingParticipantId: qualifier.qualifyingParticipantIds[0],
        })
      : tournamentEngine[assign.method]({ ...assign.payload, participantId: assign.availableParticipantIds[0] });
    expect(result.success).toEqual(true);
    expect(findings()).toEqual([]);
  }

  for (let played = 1; played;) {
    played = 0;
    for (const matchUp of matchUps()) {
      if (matchUp.winningSide || matchUp.matchUpStatus !== TO_BE_PLAYED || occupants(matchUp).length !== 2) continue;
      const result: any = tournamentEngine.setMatchUpStatus({
        matchUpId: matchUp.matchUpId,
        outcome: { winningSide: 1 },
        drawId: DRAW_ID,
      });
      expect(result.success).toEqual(true);
      expect(findings()).toEqual([]);
      played += 1;
    }
  }
}

describe('a walkover awarded to an unplaced qualifier seat', () => {
  it('EXIT beside an unplaced qualifier, then a BYE replacing a participant (nonRandom 2692)', () => {
    buildQualifyingMain(2692);
    const { structureId } = structureOf(MAIN);
    recordOfferedExit(at(structureId, 1, 4), WALKOVER, 8);
    expect(stalled()).toEqual([]);
    recordOfferedPositionAction(structureId, 5, ASSIGN_BYE);

    // CONTROL: the shape the rule looks at — started, nothing playable, somebody alone in an undecided matchUp
    const undecided = matchUps().filter((matchUp) => !matchUp.winningSide);
    expect(undecided.some((matchUp) => occupants(matchUp).length === 2)).toEqual(false);
    expect(occupants(at(structureId, 2, 2)).length).toEqual(1);
    expect(findings()).toEqual([]);

    fillAndPlayOut(structureId);
    expect(at(structureId, 3, 1).winningSide).toBeDefined();
  });

  it('a BYE replacing a participant, then EXIT beside an unplaced qualifier (nonRandom 362)', () => {
    buildQualifyingMain(362);
    const { structureId } = structureOf(MAIN);
    recordOfferedPositionAction(structureId, 8, ASSIGN_BYE);
    expect(stalled()).toEqual([]);
    recordOfferedExit(at(structureId, 1, 2), DEFAULTED, 3);

    const undecided = matchUps().filter((matchUp) => !matchUp.winningSide);
    expect(undecided.some((matchUp) => occupants(matchUp).length === 2)).toEqual(false);
    expect(occupants(at(structureId, 2, 1)).length).toEqual(1);
    expect(findings()).toEqual([]);

    fillAndPlayOut(structureId);
    expect(at(structureId, 3, 1).winningSide).toBeDefined();
  });
});

describe('a first-round seat emptied in a DOUBLE_ELIMINATION main structure', () => {
  it('a removal after a second-round result is awaiting assignment, and the draw plays out (nonRandom 1384)', () => {
    const result: any = mocksEngine.generateTournamentRecord({
      startDate: '2026-04-01',
      endDate: '2026-04-07',
      drawProfiles: [
        {
          drawType: DOUBLE_ELIMINATION,
          participantsCount: 5,
          alternatesCount: 2,
          automated: true,
          drawId: DRAW_ID,
          drawSize: 8,
        },
      ],
      nonRandom: 1384,
      setState: true,
    });
    expect(result.drawIds).toContain(DRAW_ID);
    const { structureId } = structureOf(MAIN);
    // CONTROL: the main structure is the target of a link (the backdraw winner into its final)
    expect(drawDefinitionOf().links.some((link: any) => link.target.structureId === structureId)).toEqual(true);

    const secondRound = at(structureId, 2, 2);
    expect(occupants(secondRound).length).toEqual(2);
    const scored: any = tournamentEngine.setMatchUpStatus({
      matchUpId: secondRound.matchUpId,
      outcome: { winningSide: 2 },
      drawId: DRAW_ID,
    });
    expect(scored.success).toEqual(true);
    expect(findings()).toEqual([]);

    // CONTROL: position 3 is a first-round participant whose matchUp is still to be played
    expect(occupants(at(structureId, 1, 2)).map((side: any) => side.drawPosition)).toContain(3);
    recordOfferedPositionAction(structureId, 3, REMOVE_ASSIGNMENT);

    const undecided = matchUps().filter((matchUp) => !matchUp.winningSide);
    expect(undecided.some((matchUp) => occupants(matchUp).length === 2)).toEqual(false);
    expect(undecided.some((matchUp) => occupants(matchUp).length === 1)).toEqual(true);
    expect(findings()).toEqual([]);

    fillAndPlayOut(structureId);
    expect(at(structureId, 4, 1).winningSide).toBeDefined();
  });
});
