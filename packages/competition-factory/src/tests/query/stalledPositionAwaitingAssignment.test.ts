import { getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';
import { STALLED_POSITION } from '@Query/drawDefinition/getStructureInconsistencies';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { MAIN, QUALIFYING, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { DOUBLE_WALKOVER } from '@Constants/matchUpStatusConstants';

/**
 * A SEAT AWAITING ASSIGNMENT IS NOT A STALL.
 *
 * Found by randomized testing: in a SINGLE_ELIMINATION main draw with an attached qualifying stage, ordinary calls
 * (removing an assignment, withdrawing, scoring, placing a lucky loser, placing a BYE) succeeded and left
 * `STALLED_POSITION`. In every case the participant reported as stranded was waiting on a main-draw seat that a
 * director fills by assignment: a qualifier seat whose qualifier has not been placed, or a position vacated by a
 * withdrawal or a removal. Such a seat is not owed by any matchUp, so "nothing in the draw is playable" was not the
 * same as "the draw has stopped". The qualifying results also made the draw read as started, which the rule's second
 * condition relies on to tell a stopped draw from one not yet begun.
 *
 * The evidence that these are false positives, rather than broken draws, is the second half of each case: every seat
 * is filled through the ordinary assignment calls and the draw then plays to a champion. A participant who can never
 * progress could not do that.
 *
 * The precision half: a genuinely stalled participant, waiting on a matchUp that can never produce anybody, is still
 * reported in the same draw while its qualifier seats are pending.
 */

const DRAW_ID = 'qualifying-stall';

type Step = (structureId: string, drawDefinition: any) => any;

const drawDefinitionOf = (): any => tournamentEngine.getEvent({ drawId: DRAW_ID }).drawDefinition;
const mainStructureId = (): string => {
  const main = drawDefinitionOf().structures[1];
  expect(main.stage).toEqual(MAIN);
  return main.structureId;
};
const matchUps = (): any[] => tournamentEngine.allDrawMatchUps({ inContext: true, drawId: DRAW_ID }).matchUps ?? [];
const occupants = (matchUp: any) => (matchUp.sides ?? []).filter((side: any) => side?.participantId && !side?.bye);
const inconsistencies = (): any[] =>
  (getDrawInconsistencies({ drawDefinition: drawDefinitionOf(), drawId: DRAW_ID }) as any).inconsistencies ?? [];
const stalled = () => inconsistencies().filter((finding) => finding.issueType === STALLED_POSITION);

/** the randomized-testing fixture: SE 8 with a 4-player qualifying stage producing 2 qualifiers, qualifying played */
function build(seed: number) {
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

  const qualifying = matchUps().filter((matchUp) => matchUp.stage === QUALIFYING);
  expect(qualifying.length).toEqual(2);
  for (const matchUp of qualifying) {
    const scored: any = tournamentEngine.setMatchUpStatus({
      matchUpId: matchUp.matchUpId,
      outcome: { winningSide: 1 },
      drawId: DRAW_ID,
    });
    expect(scored.success).toEqual(true);
  }

  // CONTROL: the main draw holds two qualifier seats that nobody has been placed in
  const main = drawDefinitionOf().structures[1];
  expect(
    main.positionAssignments.filter((assignment: any) => assignment.qualifier && !assignment.participantId).length,
  ).toEqual(2);
  expect(inconsistencies()).toEqual([]);
}

/** fills every open main-draw seat through the ordinary assignment calls, then plays the draw out */
function fillAndPlayOut() {
  const structureId = mainStructureId();
  const open = drawDefinitionOf().structures[1].positionAssignments.filter(
    (assignment: any) => !assignment.participantId && !assignment.bye,
  );
  expect(open.length).toBeGreaterThan(0);

  for (const { drawPosition } of open) {
    const { validActions } = tournamentEngine.positionActions({ drawId: DRAW_ID, structureId, drawPosition });
    const qualifier = validActions?.find((action: any) => action.qualifyingParticipantIds?.length);
    const alternate = validActions?.find((action: any) => action.availableAlternatesParticipantIds?.length);
    const result: any = qualifier
      ? tournamentEngine.qualifierDrawPositionAssignment({
          qualifyingParticipantId: qualifier.qualifyingParticipantIds[0],
          drawId: DRAW_ID,
          drawPosition,
          structureId,
        })
      : tournamentEngine.alternateDrawPositionAssignment({
          alternateParticipantId: alternate.availableAlternatesParticipantIds[0],
          drawId: DRAW_ID,
          drawPosition,
          structureId,
        });
    expect(result.success).toEqual(true);
    expect(stalled()).toEqual([]);
  }

  for (let played = 1; played;) {
    played = 0;
    for (const matchUp of matchUps()) {
      if (matchUp.winningSide || occupants(matchUp).length !== 2) continue;
      const result: any = tournamentEngine.setMatchUpStatus({
        matchUpId: matchUp.matchUpId,
        outcome: { winningSide: 1 },
        drawId: DRAW_ID,
      });
      expect(result.success).toEqual(true);
      played += 1;
    }
  }

  const final = matchUps().find((matchUp) => matchUp.stage === MAIN && matchUp.roundNumber === 3);
  expect(final.winningSide).toBeDefined();
  expect(inconsistencies()).toEqual([]);
}

const scenarios: { name: string; seed: number; steps: Step[] }[] = [
  {
    name: 'removing an assignment',
    seed: 2172,
    steps: [
      (structureId) => tournamentEngine.removeDrawPositionAssignment({ drawId: DRAW_ID, structureId, drawPosition: 3 }),
    ],
  },
  {
    name: 'withdrawing a participant',
    seed: 9234,
    steps: [
      (structureId) =>
        tournamentEngine.withdrawParticipantAtDrawPosition({ drawId: DRAW_ID, structureId, drawPosition: 6 }),
    ],
  },
  {
    name: 'scoring a first-round matchUp',
    seed: 1164,
    steps: [
      (_structureId, drawDefinition) =>
        tournamentEngine.setMatchUpStatus({
          matchUpId: drawDefinition.structures[1].matchUps[3].matchUpId,
          outcome: { winningSide: 2 },
          drawId: DRAW_ID,
        }),
    ],
  },
  {
    name: 'placing a lucky loser over a BYE beside a withdrawal',
    seed: 1116,
    steps: [
      (structureId) =>
        tournamentEngine.withdrawParticipantAtDrawPosition({ drawId: DRAW_ID, structureId, drawPosition: 6 }),
      (structureId) =>
        tournamentEngine.removeDrawPositionAssignment({
          replaceWithBye: true,
          drawId: DRAW_ID,
          drawPosition: 5,
          structureId,
        }),
      (structureId, drawDefinition) =>
        tournamentEngine.luckyLoserDrawPositionAssignment({
          luckyLoserParticipantId: drawDefinition.structures[0].positionAssignments[3].participantId,
          drawId: DRAW_ID,
          drawPosition: 5,
          structureId,
        }),
    ],
  },
  {
    name: 'placing a BYE where a participant withdrew',
    seed: 5856,
    steps: [
      (structureId) =>
        tournamentEngine.withdrawParticipantAtDrawPosition({ drawId: DRAW_ID, structureId, drawPosition: 7 }),
      (structureId) => tournamentEngine.assignDrawPositionBye({ drawId: DRAW_ID, structureId, drawPosition: 7 }),
    ],
  },
];

describe('a main-draw seat awaiting assignment beside a qualifying stage', () => {
  it.each(scenarios)('$name (nonRandom $seed) leaves the draw consistent, and it plays out', ({ seed, steps }) => {
    build(seed);
    for (const step of steps) {
      const result: any = step(mainStructureId(), drawDefinitionOf());
      expect(result.success).toEqual(true);
      expect(stalled()).toEqual([]);
    }
    expect(inconsistencies()).toEqual([]);

    // CONTROL: the shape the rule looks at is present, so the rule had its chance — nothing in the draw is playable
    // and somebody holds a matchUp alone
    const undecided = matchUps().filter((matchUp) => !matchUp.winningSide);
    expect(undecided.some((matchUp) => occupants(matchUp).length === 2)).toEqual(false);
    expect(undecided.some((matchUp) => occupants(matchUp).length === 1)).toEqual(true);

    fillAndPlayOut();
  });
});

it('a vacated seat in a started draw without qualifying is awaiting assignment, not stalled', () => {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      { drawType: SINGLE_ELIMINATION, drawSize: 4, participantsCount: 4, alternatesCount: 1, drawId: DRAW_ID },
    ],
    setState: true,
  });
  const structureId = drawDefinitionOf().structures[0].structureId;
  const first = matchUps().find((matchUp) => matchUp.roundNumber === 1 && matchUp.roundPosition === 1);
  const scored: any = tournamentEngine.setMatchUpStatus({
    matchUpId: first.matchUpId,
    outcome: { winningSide: 1 },
    drawId: DRAW_ID,
  });
  expect(scored.success).toEqual(true);

  const removed: any = tournamentEngine.removeDrawPositionAssignment({ drawId: DRAW_ID, structureId, drawPosition: 3 });
  expect(removed.success).toEqual(true);
  // CONTROL: started, nothing playable, two participants each alone in a matchUp
  expect(matchUps().filter((matchUp) => !matchUp.winningSide && occupants(matchUp).length === 1).length).toEqual(2);
  expect(inconsistencies()).toEqual([]);

  const { validActions } = tournamentEngine.positionActions({ drawId: DRAW_ID, structureId, drawPosition: 3 });
  const alternate = validActions?.find((action: any) => action.availableAlternatesParticipantIds?.length);
  const assigned: any = tournamentEngine.alternateDrawPositionAssignment({
    alternateParticipantId: alternate.availableAlternatesParticipantIds[0],
    drawId: DRAW_ID,
    drawPosition: 3,
    structureId,
  });
  expect(assigned.success).toEqual(true);
  expect(inconsistencies()).toEqual([]);
});

it('still reports a participant waiting on a matchUp that can never produce anybody, beside pending qualifier seats', () => {
  // seed 2172: the qualifier seats are positions 6 and 7, both in the bottom half
  build(2172);
  const at = (roundNumber: number, roundPosition: number) =>
    matchUps().find(
      (matchUp) =>
        matchUp.stage === MAIN && matchUp.roundNumber === roundNumber && matchUp.roundPosition === roundPosition,
    );
  // CONTROL: the top half holds the BYE holder at R2 P1, waiting on R1 P2; the bottom half waits on its qualifiers
  expect(occupants(at(2, 1)).length).toEqual(1);
  expect(occupants(at(1, 2)).length).toEqual(2);

  // R1 P2 written onto the stored record as a DOUBLE_WALKOVER whose cascade never ran: its winner seat in R2 P1 can
  // never be filled — the shape `playStalledChain` builds, and the shape every natural stall had
  const tournamentRecord: any = tournamentEngine.getTournament().tournamentRecord;
  const origin = at(1, 2);
  const stored = tournamentRecord.events[0].drawDefinitions[0].structures[1].matchUps.find(
    (matchUp: any) => matchUp.matchUpId === origin.matchUpId,
  );
  stored.matchUpStatus = DOUBLE_WALKOVER;
  tournamentEngine.setState(tournamentRecord);

  const findings = stalled();
  expect(findings.map((finding) => finding.matchUpId)).toEqual([at(2, 1).matchUpId]);
  // the bottom half's participants, each alone opposite a qualifier seat, are not reported
  for (const roundPosition of [3, 4]) {
    const pending = at(1, roundPosition);
    expect(occupants(pending).length).toEqual(1);
    expect(findings.some((finding) => finding.matchUpId === pending.matchUpId)).toEqual(false);
  }
});
