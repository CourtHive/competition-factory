import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { EXIT, SCORE } from '@Constants/matchUpActionConstants';
import {
  CONSOLATION,
  CURTIS_CONSOLATION,
  FEED_IN_CHAMPIONSHIP,
  MAIN,
  PLAY_OFF,
} from '@Constants/drawDefinitionConstants';
import {
  ALTERNATE_PARTICIPANT,
  ASSIGN_PARTICIPANT,
  REMOVE_ASSIGNMENT,
  ASSIGN_BYE,
} from '@Constants/positionActionConstants';

/**
 * A PLACEMENT THAT AWARDS AN EXIT SENDS ITS LOSER ON — found by randomized testing.
 *
 * A WALKOVER or DEFAULTED recorded against a participant whose opponent has not arrived waits for the opponent. When a
 * position action advances somebody into it through BYEs (a participant replaced with a BYE beside a BYE, a BYE placed
 * on an emptied seat, a participant or alternate placed beside a run of BYEs), the arrival is awarded the exit. The
 * participant who exited is that matchUp's loser, and forward play sends them over its loser link. The placement did
 * not: in FEED_IN_CHAMPIONSHIP the consolation final waited for the main final's loser, and in CURTIS_CONSOLATION the
 * play-off waited for a semifinal's loser, each holding a participant whose opponent could never arrive
 * (`STALLED_POSITION`), with nothing offered at the seat or the matchUp. A participant placement instead left a BYE in
 * the loser's seat.
 *
 * Each case runs twice: as found, and with the exit entered after the placement. Both end on the same draw, and both
 * are then played to their champions through the actions the draw offers, with the checker and the invariants clean
 * after every call.
 */

const DRAW_ID = 'd';

const matchUps = (): any[] => tournamentEngine.allDrawMatchUps({ inContext: true, drawId: DRAW_ID }).matchUps ?? [];
const drawDefinitionOf = (): any => tournamentEngine.getEvent({ drawId: DRAW_ID }).drawDefinition;
const occupants = (matchUp: any) => (matchUp.sides ?? []).filter((side: any) => side?.participantId && !side?.bye);
const structureIdOf = (stage: string): string =>
  drawDefinitionOf().structures.find((structure: any) => structure.stage === stage).structureId;
const at = (stage: string, roundNumber: number, roundPosition: number): any =>
  matchUps().find(
    (matchUp) =>
      matchUp.structureId === structureIdOf(stage) &&
      matchUp.roundNumber === roundNumber &&
      matchUp.roundPosition === roundPosition,
  );
const seatOf = (stage: string, drawPosition: number): any =>
  drawDefinitionOf()
    .structures.find((structure: any) => structure.stage === stage)
    .positionAssignments.find((assignment: any) => assignment.drawPosition === drawPosition);

function findings(): string[] {
  const drawDefinition = drawDefinitionOf();
  const { inconsistencies = [] } = getDrawInconsistencies({ drawDefinition, drawId: DRAW_ID }) as any;
  const violations = getInvariantViolations({ matchUps: matchUps(), drawDefinition });
  return [
    ...inconsistencies.map((finding: any) => `${finding.issueType}:${finding.matchUpId}`),
    ...violations.map((violation: any) => `${violation.rule}:${violation.matchUpId}`),
  ];
}

/** the randomized-testing fixture: an 8-draw holding 5 participants and 2 alternates */
function generate(drawType: string, seed: number) {
  const drawProfiles: any[] = [
    { participantsCount: 5, alternatesCount: 2, automated: true, drawId: DRAW_ID, drawSize: 8, drawType },
  ];
  if (seed % 8 === 0) drawProfiles.push({ drawId: 'other', drawType: 'SINGLE_ELIMINATION', drawSize: 4 });
  const result: any = mocksEngine.generateTournamentRecord({
    startDate: '2026-04-01',
    endDate: '2026-04-07',
    nonRandom: seed,
    setState: true,
    drawProfiles,
  });
  expect(result.drawIds).toContain(DRAW_ID);
  expect(findings()).toEqual([]);
}

function expectSettled(result: any) {
  expect(result.error).toBeUndefined();
  expect(result.success).toEqual(true);
  expect(findings()).toEqual([]);
}

/** the position action `type` the draw offers at a MAIN seat, taken with `choose` picking any participant it lists */
function offeredPosition(drawPosition: number, type: string, choose?: (action: any) => Record<string, string>) {
  const structureId = structureIdOf(MAIN);
  const { validActions } = tournamentEngine.positionActions({ drawId: DRAW_ID, structureId, drawPosition });
  const action = validActions?.find((candidate: any) => candidate.type === type);
  expect(action, `${type} offered at ${drawPosition}`).toBeDefined();
  const result: any = tournamentEngine[action.method]({ ...action.payload, ...choose?.(action) });
  expectSettled(result);
  return action;
}

/** a SCORE the draw offers on a MAIN matchUp, with `winningSide` */
function offeredScore(roundNumber: number, roundPosition: number, winningSide: number) {
  const { matchUpId } = at(MAIN, roundNumber, roundPosition);
  const { validActions } = tournamentEngine.matchUpActions({ drawId: DRAW_ID, matchUpId });
  expect(validActions.some((action: any) => action.type === SCORE)).toEqual(true);
  expectSettled(tournamentEngine.setMatchUpStatus({ drawId: DRAW_ID, matchUpId, outcome: { winningSide } }));
}

/**
 * An exit recorded on a MAIN matchUp for `winningSide`: the EXIT the draw offers while one side is empty, or the
 * outcome its SCORE action takes once both participants are there.
 */
function offeredExit(roundNumber: number, roundPosition: number, matchUpStatus: string, winningSide: number) {
  const { matchUpId } = at(MAIN, roundNumber, roundPosition);
  const { validActions } = tournamentEngine.matchUpActions({ drawId: DRAW_ID, matchUpId });
  const exit = validActions.find((action: any) => action.type === EXIT);
  if (exit) {
    expect(exit.payload.matchUpStatuses).toContain(matchUpStatus);
    expect(exit.payload.outcome.winningSide).toEqual(winningSide);
  } else {
    expect(occupants(at(MAIN, roundNumber, roundPosition)).length).toEqual(2);
    expect(validActions.some((action: any) => action.type === SCORE)).toEqual(true);
  }
  const outcome = { matchUpStatus, winningSide };
  expectSettled(tournamentEngine.setMatchUpStatus({ drawId: DRAW_ID, matchUpId, outcome }));
}

/** the draw as a director reads it: every seat, and every matchUp's status, winner and participants */
function projection() {
  const seats = drawDefinitionOf().structures.map((structure: any) =>
    structure.positionAssignments.map(({ drawPosition, participantId, bye }: any) => [
      drawPosition,
      participantId,
      !!bye,
    ]),
  );
  const games = matchUps()
    .map((matchUp) => ({
      key: `${matchUp.stage}|${matchUp.roundNumber}|${matchUp.roundPosition}`,
      sides: matchUp.sides.map((side: any) => (side.bye ? 'BYE' : (side.participantId ?? null))),
      matchUpStatus: matchUp.matchUpStatus,
      winningSide: matchUp.winningSide,
    }))
    .sort((a, b) => a.key.localeCompare(b.key));
  return { seats, games };
}

/** every open seat filled and every matchUp played through the actions the draw offers, checker clean throughout */
function playToChampions() {
  for (const structure of drawDefinitionOf().structures) {
    for (const { drawPosition } of structure.positionAssignments.filter(
      (seat: any) => !seat.participantId && !seat.bye,
    )) {
      const { structureId } = structure;
      const { validActions } = tournamentEngine.positionActions({ drawId: DRAW_ID, structureId, drawPosition });
      const assign = validActions.find((action: any) => action.type === ASSIGN_PARTICIPANT);
      expect(assign, `ASSIGN offered at ${structure.structureName} ${drawPosition}`).toBeDefined();
      const participantId = assign.availableParticipantIds[0];
      expectSettled(tournamentEngine[assign.method]({ ...assign.payload, participantId }));
    }
  }
  for (let played = 1; played;) {
    played = 0;
    for (const matchUp of matchUps()) {
      if (matchUp.winningSide || matchUp.matchUpStatus !== TO_BE_PLAYED || occupants(matchUp).length !== 2) continue;
      const { validActions } = tournamentEngine.matchUpActions({ drawId: DRAW_ID, matchUpId: matchUp.matchUpId });
      expect(validActions.some((action: any) => action.type === SCORE)).toEqual(true);
      const { matchUpId } = matchUp;
      expectSettled(tournamentEngine.setMatchUpStatus({ drawId: DRAW_ID, matchUpId, outcome: { winningSide: 1 } }));
      played += 1;
    }
  }
  // CONTROL: something was left to play, and nothing is now
  expect(matchUps().filter((matchUp) => matchUp.matchUpStatus === TO_BE_PLAYED)).toEqual([]);
}

/** runs `steps`, then checks the loser of the awarded exit stands at `loserSeat` and the draw plays out */
function run(seed: number, drawType: string, steps: (() => void)[]) {
  generate(drawType, seed);
  for (const step of steps) step();
  const state = projection();
  playToChampions();
  return state;
}

/** the participant at `stage` drawPosition `drawPosition` — read before the steps, since the steps move seats */
const participantAt = (stage: string, drawPosition: number) => seatOf(stage, drawPosition).participantId;

describe('a BYE that advances somebody into a recorded exit sends the exited participant over the loser link', () => {
  it('FEED_IN_CHAMPIONSHIP 8/5, nonRandom 8324: the main final loser reaches the consolation final', () => {
    const exitLast = run(8324, FEED_IN_CHAMPIONSHIP, [
      () => offeredScore(2, 1, 1),
      () => offeredPosition(6, ASSIGN_BYE),
      () => offeredPosition(5, ASSIGN_BYE),
      () => offeredExit(3, 1, WALKOVER, 2),
    ]);

    let finalist: string | undefined;
    const asFound = run(8324, FEED_IN_CHAMPIONSHIP, [
      () => offeredScore(2, 1, 1),
      () => offeredPosition(6, ASSIGN_BYE),
      () => {
        finalist = participantAt(MAIN, 1);
        // CONTROL: the final holds one participant, and the exit recorded against them waits for the other
        expect(occupants(at(MAIN, 3, 1)).map((side: any) => side.participantId)).toEqual([finalist]);
        offeredExit(3, 1, WALKOVER, 2);
        expect(at(MAIN, 3, 1).winningSide).toBeUndefined();
      },
      () => {
        // the BYE replacing the participant at 5 makes 5|6 a double BYE: 8 advances through two BYEs and takes the final
        expect(seatOf(MAIN, 5).participantId).toBeDefined();
        offeredPosition(5, ASSIGN_BYE);
        expect(at(MAIN, 3, 1).winningSide).toEqual(2);
        expect(seatOf(CONSOLATION, 1).participantId).toEqual(finalist);
        expect(occupants(at(CONSOLATION, 4, 1)).length).toEqual(2);
      },
    ]);
    expect(finalist).toBeDefined();
    expect(asFound).toEqual(exitLast);
  });

  it('FEED_IN_CHAMPIONSHIP 8/5, nonRandom 7882: a BYE placed on an emptied seat earlier, then the replacement', () => {
    const removeAndScore = [
      () => offeredPosition(8, REMOVE_ASSIGNMENT),
      () => offeredScore(2, 1, 1),
      () => offeredPosition(8, ASSIGN_BYE),
    ];
    const exitLast = run(7882, FEED_IN_CHAMPIONSHIP, [
      ...removeAndScore,
      () => offeredPosition(5, ASSIGN_BYE),
      () => offeredExit(3, 1, WALKOVER, 2),
    ]);

    let finalist: string | undefined;
    const asFound = run(7882, FEED_IN_CHAMPIONSHIP, [
      ...removeAndScore,
      () => {
        finalist = participantAt(MAIN, 1);
        offeredExit(3, 1, WALKOVER, 2);
      },
      () => {
        offeredPosition(5, ASSIGN_BYE);
        expect(seatOf(CONSOLATION, 1).participantId).toEqual(finalist);
        expect(occupants(at(CONSOLATION, 4, 1)).length).toEqual(2);
      },
    ]);
    expect(finalist).toBeDefined();
    expect(asFound).toEqual(exitLast);
  });

  it('CURTIS_CONSOLATION 8/5, nonRandom 5304: two waiting exits awarded in turn, and the defaulted semifinalist plays off', () => {
    const exitsLast = run(5304, CURTIS_CONSOLATION, [
      () => offeredScore(2, 1, 1),
      () => offeredPosition(5, ASSIGN_BYE),
      () => offeredExit(2, 2, DEFAULTED, 1),
      () => offeredExit(3, 1, WALKOVER, 2),
    ]);

    let defaulted: string | undefined;
    const asFound = run(5304, CURTIS_CONSOLATION, [
      () => {
        defaulted = participantAt(MAIN, 8);
        offeredExit(2, 2, DEFAULTED, 1);
      },
      () => offeredScore(2, 1, 1),
      () => offeredExit(3, 1, WALKOVER, 2),
      () => {
        offeredPosition(5, ASSIGN_BYE);
        expect(at(MAIN, 2, 2).winningSide).toEqual(1);
        expect(at(MAIN, 3, 1).winningSide).toEqual(2);
        expect(seatOf(PLAY_OFF, 2).participantId).toEqual(defaulted);
        expect(occupants(at(PLAY_OFF, 1, 1)).length).toEqual(2);
      },
    ]);
    expect(defaulted).toBeDefined();
    expect(asFound).toEqual(exitsLast);
  });
});

describe('every placement that awards a recorded exit sends its loser on (FEED_IN_CHAMPIONSHIP 8/5, nonRandom 8324)', () => {
  const prelude = () => [
    () => offeredScore(2, 1, 1),
    () => offeredPosition(6, ASSIGN_BYE),
    () => offeredExit(3, 1, WALKOVER, 2),
  ];

  function expectLoserSent(placement: () => void) {
    let finalist: string | undefined;
    run(8324, FEED_IN_CHAMPIONSHIP, [
      ...prelude(),
      () => {
        finalist = participantAt(MAIN, 1);
        placement();
        expect(at(MAIN, 3, 1).winningSide).toEqual(2);
        expect(seatOf(CONSOLATION, 1).participantId).toEqual(finalist);
        expect(seatOf(CONSOLATION, 1).bye).toBeUndefined();
      },
    ]);
    expect(finalist).toBeDefined();
  }

  it('a BYE placed on the seat a removal emptied', () => {
    expectLoserSent(() => {
      offeredPosition(5, REMOVE_ASSIGNMENT);
      offeredPosition(5, ASSIGN_BYE);
    });
  });

  it('a participant placed beside two BYEs', () => {
    expectLoserSent(() => {
      const removed = participantAt(MAIN, 8);
      offeredPosition(8, REMOVE_ASSIGNMENT);
      offeredPosition(5, ASSIGN_BYE);
      offeredPosition(8, ASSIGN_PARTICIPANT, (action) => {
        expect(action.availableParticipantIds).toContain(removed);
        return { participantId: removed };
      });
    });
  });

  it('an alternate placed beside two BYEs', () => {
    expectLoserSent(() => {
      offeredPosition(8, REMOVE_ASSIGNMENT);
      offeredPosition(5, ASSIGN_BYE);
      offeredPosition(8, ALTERNATE_PARTICIPANT, (action) => ({
        alternateParticipantId: action.availableAlternatesParticipantIds[0],
      }));
    });
  });
});
