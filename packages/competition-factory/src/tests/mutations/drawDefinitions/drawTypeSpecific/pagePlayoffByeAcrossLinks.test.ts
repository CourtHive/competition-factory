import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { byeWalkRefusal } from '@Mutate/matchUps/drawPositions/byeWalkRefusal';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, describe, expect, it, vi } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';

// constants and types
import { ALTERNATE_PARTICIPANT, ASSIGN_BYE, ASSIGN_PARTICIPANT } from '@Constants/positionActionConstants';
import { PAGE_PLAYOFF } from '@Constants/drawDefinitionConstants';

/**
 * A PAGE_PLAYOFF'S BYE ADVANCEMENTS CROSS ITS LINKS, AND COME BACK WHEN THE SEAT CHANGES.
 *
 * Qualifier 1's winner goes to the Final and its loser to Qualifier 2; the Eliminator's winner goes to Qualifier 2;
 * Qualifier 2's winner goes to the Final (`page-playoff.mdx`). A participant beside a BYE at the source of a WINNER
 * link crosses it while the target is undecided: the engine owes that crossing (`BYE_ADVANCEMENT_MISSING_ACROSS_LINK`,
 * query-governor.md).
 *
 * Found by randomized testing, each from a fresh draw (`nonRandom`), every call offered by `positionActions` or
 * `matchUpActions` and called with its own payload:
 *  - a positional action that left a participant beside a BYE (a BYE placed, a removal replaced with a BYE) did not
 *    send them on to the Final;
 *  - a positional action or a corrected result that changed who stood beside a BYE left the old occupant in the Final;
 *  - Qualifier 2 takes one position from each of two links and both name its side 1: a BYE sent by Qualifier 1 was
 *    written over the Eliminator winner already seated there, or refused `ERR_EXISTING_POSITION_ASSIGNMENT`, and removing
 *    a Qualifier 1 seat emptied the Eliminator winner's seat.
 */

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
});

const drawId = 'page-playoff';

type Step = (fresh: Fresh) => any;
type Fresh = {
  q1: string;
  eliminator: string;
  q1Seat: (drawPosition: number) => string;
  participant: (i: number) => string;
};

function freshDraw(seed: number): Fresh {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      { drawType: PAGE_PLAYOFF, drawSize: 4, participantsCount: 4, alternatesCount: 2, automated: true, drawId },
    ],
    startDate: '2026-04-01',
    endDate: '2026-04-07',
    nonRandom: seed,
    setState: true,
  });
  const record: any = structuredClone(tournamentEngine.getTournament().tournamentRecord);
  const [q1, eliminator] = record.events[0].drawDefinitions[0].structures;
  return {
    q1Seat: (drawPosition) =>
      q1.positionAssignments.find((assignment: any) => assignment.drawPosition === drawPosition).participantId,
    participant: (i) => record.participants[i].participantId,
    eliminator: eliminator.matchUps[0].matchUpId,
    q1: q1.structureId,
  };
}

const structureNamed = (name: string) =>
  tournamentEngine.getEvent({ drawId }).drawDefinition.structures.find((s: any) => s.structureName === name);

/** who stands in a structure's only matchUp, by side */
function sides(name: string) {
  const { structureId } = structureNamed(name);
  const matchUp = tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps.find((m: any) => m.structureId === structureId);
  return matchUp.sides.map((side: any) => (side.bye && 'BYE') || side.participantId || '-');
}

/** the draw's issues: the repo's checker and the harness invariants, keyed so a new one can be told from an old one */
function issues(): string[] {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const { matchUps } = tournamentEngine.allDrawMatchUps({ drawId, inContext: true });
  const { inconsistencies = [] } = tournamentEngine.getStructureInconsistencies({ drawId }) as any;
  return [
    ...inconsistencies.map((issue: any) => `${issue.issueType}|${issue.matchUpId ?? issue.structureId}`),
    ...getInvariantViolations({ matchUps, drawDefinition }).map((v) => `${v.rule}|${v.matchUpId ?? v.structureId}`),
  ];
}

const byeReplacement =
  (drawPosition: number): Step =>
  ({ q1 }) =>
    tournamentEngine.removeDrawPositionAssignment({ structureId: q1, replaceWithBye: true, drawPosition, drawId });
const removal =
  (drawPosition: number): Step =>
  ({ q1 }) =>
    tournamentEngine.removeDrawPositionAssignment({ structureId: q1, drawPosition, drawId });
const scoreEliminator =
  (winningSide: number): Step =>
  ({ eliminator }) =>
    tournamentEngine.setMatchUpStatus({ matchUpId: eliminator, outcome: { winningSide }, drawId });
const alternate =
  (drawPosition: number, alternateParticipantId: (fresh: Fresh) => string): Step =>
  (fresh) =>
    tournamentEngine.alternateDrawPositionAssignment({
      alternateParticipantId: alternateParticipantId(fresh),
      structureId: fresh.q1,
      drawPosition,
      drawId,
    });

/** the call is on the menu for its seat (or its matchUp) with the payload it is made with */
function expectOffered(type: string, payload: any) {
  if (payload.matchUpId) {
    const { validActions } = tournamentEngine.matchUpActions({ matchUpId: payload.matchUpId, drawId });
    expect(validActions.map((action: any) => action.type)).toContain('SCORE');
    return;
  }
  const { validActions } = tournamentEngine.positionActions({
    drawPosition: payload.drawPosition,
    structureId: payload.structureId,
    drawId,
  });
  const action = validActions.find((candidate: any) => candidate.type === type);
  expect(action, type).toBeDefined();
  expect(action.method).toEqual(payload.method);
  const offeredIds = action.availableAlternatesParticipantIds ?? action.availableParticipantIds;
  if (payload.participantId) expect(offeredIds).toContain(payload.participantId);
}

type Case = {
  seed: number;
  prepare: Step[];
  call: (fresh: Fresh) => { type: string; method: string; payload: any };
  expected: (fresh: Fresh) => { final: string[]; q2?: string[] };
};

function run({ seed, prepare, call, expected }: Case) {
  const fresh = freshDraw(seed);
  for (const step of prepare) expect(step(fresh).error).toBeUndefined();

  const { type, method, payload } = call(fresh);
  expectOffered(type, { ...payload, method });
  const before = new Set(issues());
  const result: any = (tournamentEngine as any)[method]({ ...payload, drawId });
  expect(result.error).toBeUndefined();
  expect(issues().filter((issue) => !before.has(issue))).toEqual([]);

  const { final, q2 } = expected(fresh);
  expect(sides('Final').toSorted()).toEqual(final.toSorted());
  if (q2) expect(sides('Qualifier 2').toSorted()).toEqual(q2.toSorted());
}

describe('a participant left beside a BYE in Qualifier 1 goes on to the Final', () => {
  it('when the removal of their opponent is replaced with a BYE', () => {
    run({
      seed: 499,
      prepare: [],
      call: ({ q1 }) => ({
        type: ASSIGN_BYE,
        method: 'removeDrawPositionAssignment',
        payload: { structureId: q1, drawPosition: 1, replaceWithBye: true },
      }),
      expected: ({ q1Seat }) => ({ final: [q1Seat(2), '-'], q2: ['BYE', '-'] }),
    });
  });

  it('when a BYE is assigned to their opponent seat, emptied first', () => {
    run({
      seed: 1562,
      prepare: [removal(2)],
      call: ({ q1 }) => ({
        type: ASSIGN_BYE,
        method: 'assignDrawPositionBye',
        payload: { structureId: q1, drawPosition: 2, isPositionAction: true },
      }),
      expected: ({ q1Seat }) => ({ final: [q1Seat(1), '-'], q2: ['BYE', '-'] }),
    });
  });
});

describe('the BYE Qualifier 1 sends to Qualifier 2 takes the seat the Eliminator winner left open', () => {
  it('is assigned, not refused, after the Eliminator is played, and both cross to the Final', () => {
    run({
      seed: 324,
      prepare: [removal(2), scoreEliminator(2)],
      call: ({ q1 }) => ({
        type: ASSIGN_BYE,
        method: 'assignDrawPositionBye',
        payload: { structureId: q1, drawPosition: 2, isPositionAction: true },
      }),
      expected: ({ q1Seat }) => {
        const eliminatorWinner = sides('Eliminator')[1];
        return { final: [q1Seat(1), eliminatorWinner], q2: [eliminatorWinner, 'BYE'] };
      },
    });
  });

  it('keeps the Eliminator winner, so a later assignment beside the BYE meets them in the Final', () => {
    run({
      seed: 3642,
      prepare: [removal(2), scoreEliminator(2), byeReplacement(1)],
      call: ({ q1, q1Seat }) => ({
        type: ASSIGN_PARTICIPANT,
        method: 'assignDrawPosition',
        payload: { structureId: q1, drawPosition: 2, participantId: q1Seat(1) },
      }),
      expected: ({ q1Seat }) => {
        const eliminatorWinner = sides('Eliminator')[1];
        return { final: [q1Seat(1), eliminatorWinner], q2: [eliminatorWinner, 'BYE'] };
      },
    });
  });

  it('keeps the Eliminator winner when an alternate takes the seat beside the BYE', () => {
    run({
      seed: 9456,
      prepare: [scoreEliminator(1), byeReplacement(2)],
      call: ({ q1, participant }) => ({
        type: ALTERNATE_PARTICIPANT,
        method: 'alternateDrawPositionAssignment',
        payload: { structureId: q1, drawPosition: 1, alternateParticipantId: participant(4) },
      }),
      expected: ({ participant }) => {
        const eliminatorWinner = sides('Eliminator')[0];
        return { final: [participant(4), eliminatorWinner], q2: [eliminatorWinner, 'BYE'] };
      },
    });
  });
});

describe('whoever crossed beside a BYE comes back when somebody else takes their place', () => {
  it('a corrected Eliminator result sends its new winner to the Final in place of the old', () => {
    const record = vi.spyOn(recording, 'recordWholeCall').mockClear();
    run({
      seed: 2436,
      prepare: [byeReplacement(1), scoreEliminator(1)],
      call: ({ eliminator }) => ({
        type: 'SCORE',
        method: 'setMatchUpStatus',
        payload: { matchUpId: eliminator, outcome: { winningSide: 2 } },
      }),
      expected: ({ q1Seat }) => ({ final: [q1Seat(2), sides('Eliminator')[1]] }),
    });
    expect(record).not.toHaveBeenCalled();
    record.mockRestore();
  });

  it('a corrected Eliminator result leaves the Final open for the Qualifier 1 seat still to be filled', () => {
    run({
      seed: 5592,
      prepare: [byeReplacement(1), removal(2), scoreEliminator(2), scoreEliminator(1)],
      call: ({ q1, q1Seat }) => ({
        type: ASSIGN_PARTICIPANT,
        method: 'assignDrawPosition',
        payload: { structureId: q1, drawPosition: 2, participantId: q1Seat(2) },
      }),
      expected: ({ q1Seat }) => ({ final: [q1Seat(2), sides('Eliminator')[0]] }),
    });
  });

  it('an alternate beside the BYE replaces the occupant in the Final too', () => {
    run({
      seed: 8955,
      prepare: [byeReplacement(1), scoreEliminator(1)],
      call: ({ q1, q1Seat }) => ({
        type: ALTERNATE_PARTICIPANT,
        method: 'alternateDrawPositionAssignment',
        payload: { structureId: q1, drawPosition: 2, alternateParticipantId: q1Seat(1) },
      }),
      expected: ({ q1Seat }) => ({ final: [q1Seat(1), sides('Eliminator')[0]] }),
    });
  });

  it('a participant placed on the BYE seat makes Qualifier 1 a match, and takes back both crossings', () => {
    run({
      seed: 8131,
      prepare: [byeReplacement(1), scoreEliminator(1), alternate(2, ({ participant }) => participant(5))],
      call: ({ q1, q1Seat }) => ({
        type: ASSIGN_PARTICIPANT,
        method: 'assignDrawPosition',
        payload: { structureId: q1, drawPosition: 1, participantId: q1Seat(2) },
      }),
      expected: () => ({ final: ['-', '-'], q2: ['-', sides('Eliminator')[0]] }),
    });
  });

  it('the walk check before a BYE is placed reads the same open Qualifier 2 seat as the writer', () => {
    const fresh = freshDraw(324);
    for (const step of [removal(2), scoreEliminator(2)]) expect(step(fresh).success).toBe(true);
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const { refusal } = byeWalkRefusal({ drawDefinition, structureId: fresh.q1, drawPosition: 2 });
    expect(refusal).toBeUndefined();
  });
});
