import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { COMPASS, FIRST_MATCH_LOSER_CONSOLATION, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { DEFAULTED, DOUBLE_DEFAULT } from '@Constants/matchUpStatusConstants';

type Step = { at: string; outcome: any };

/**
 * A record can store a structure with fewer position assignments than its matchUps list: an empty array, written by
 * some converters for consolation structures. A seat a matchUp lists is still the structure's own. A loser directed
 * there takes it, and its assignment is added, as a BYE placed there adds one. Before, a loser fell back to the first
 * seat of the target that had an assignment, and took the seat a double exit's BYE held.
 */
function generate(drawType: string, drawSize: number) {
  const {
    drawIds: [drawId],
    tournamentRecord,
  } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawType, drawSize }] });
  return { drawId, tournamentRecord };
}

function scenario({ generated, emptied, steps }: { generated: any; emptied?: string; steps: Step[] }) {
  const { drawId } = generated;
  const tournamentRecord = structuredClone(generated.tournamentRecord);
  const drawDefinition: any = tournamentRecord.events?.[0].drawDefinitions?.[0];
  for (const structure of drawDefinition.structures)
    if (structure.structureName === emptied) structure.positionAssignments = [];
  tournamentEngine.setState(tournamentRecord);

  const results = steps.map(({ at, outcome }) => {
    const [structureName, roundNumber, roundPosition] = at.split('|');
    const { matchUps } = tournamentEngine.allDrawMatchUps({ inContext: true, drawId });
    const target = matchUps.find(
      (matchUp: any) =>
        matchUp.structureName === structureName &&
        matchUp.roundNumber === Number(roundNumber) &&
        matchUp.roundPosition === Number(roundPosition),
    );
    return tournamentEngine.setMatchUpStatus({
      matchUpId: target.matchUpId,
      propagateExitStatus: true,
      outcome,
      drawId,
    });
  });

  // what each seat holds, by structure: participants and BYEs, not whether an empty seat has an assignment
  const { drawDefinition: written } = tournamentEngine.getEvent({ drawId });
  const seats = Object.fromEntries(
    written.structures.map((structure: any) => [
      structure.structureName,
      structure.positionAssignments
        .filter((assignment: any) => assignment.participantId || assignment.bye)
        .map((assignment: any) => [assignment.drawPosition, assignment.bye ? 'BYE' : assignment.participantId])
        .sort((a: any[], b: any[]) => a[0] - b[0]),
    ]),
  );
  const { matchUps } = tournamentEngine.allDrawMatchUps({ drawId });
  const statuses = Object.fromEntries(
    matchUps.map((matchUp: any) => [matchUp.matchUpId, [matchUp.matchUpStatus, matchUp.winningSide]]),
  );
  return { results, seats, statuses, drawId };
}

describe('a loser directed to a seat its structure stored no assignment for', () => {
  it('takes its own seat in an FMLC consolation, beside the BYE of a double exit', () => {
    const steps: Step[] = [
      { at: 'Main|1|1', outcome: { matchUpStatus: DOUBLE_DEFAULT } },
      { at: 'Main|1|2', outcome: { winningSide: 1 } },
      { at: 'Main|1|2', outcome: { winningSide: 2 } },
      { at: 'Main|1|2', outcome: { matchUpStatus: DEFAULTED, winningSide: 1 } },
    ];
    const generated = generate(FIRST_MATCH_LOSER_CONSOLATION, 8);
    const stored = scenario({ generated, steps });
    const emptied = scenario({ generated, emptied: 'Consolation', steps });

    // the receiving side can be verified, so every call is accepted
    expect(emptied.results.map((result) => result.error)).toEqual([undefined, undefined, undefined, undefined]);
    expect(emptied.seats.Consolation).toEqual(stored.seats.Consolation);
    expect(emptied.statuses).toEqual(stored.statuses);
    // the double exit's BYE keeps drawPosition 3; the loser of Main|1|2 sits on 4
    expect(emptied.seats.Consolation.find(([drawPosition]: any[]) => drawPosition === 3)?.[1]).toEqual('BYE');
    expect(emptied.seats.Consolation.find(([drawPosition]: any[]) => drawPosition === 4)?.[1]).not.toEqual('BYE');
  });

  it('takes its own seat in a COMPASS West', () => {
    const steps: Step[] = [
      { at: 'East|1|4', outcome: { matchUpStatus: DOUBLE_DEFAULT } },
      { at: 'East|1|3', outcome: { winningSide: 2 } },
    ];
    const generated = generate(COMPASS, 16);
    const stored = scenario({ generated, steps });
    const emptied = scenario({ generated, emptied: 'West', steps });

    expect(emptied.results.map((result) => result.error)).toEqual([undefined, undefined]);
    expect(emptied.seats.West).toEqual(stored.seats.West);
    expect(emptied.statuses).toEqual(stored.statuses);
  });

  it('places a participant on a listed seat with no assignment, and still refuses a drawPosition the structure lacks', () => {
    const generated = generate(SINGLE_ELIMINATION, 8);
    const { drawId } = scenario({ generated, emptied: 'Main', steps: [] });
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const structureId = drawDefinition.structures[0].structureId;
    const { participants } = tournamentEngine.getParticipants();
    const participantId = participants[0].participantId;

    let result: any = tournamentEngine.assignDrawPosition({ drawId, structureId, drawPosition: 99, participantId });
    expect(result.error).toBeDefined();
    expect(tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0].positionAssignments).toEqual([]);

    result = tournamentEngine.assignDrawPosition({ drawId, structureId, drawPosition: 3, participantId });
    expect(result.error).toBeUndefined();
    const assignments = tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0].positionAssignments;
    expect(assignments).toEqual([{ drawPosition: 3, participantId }]);
  });
});
