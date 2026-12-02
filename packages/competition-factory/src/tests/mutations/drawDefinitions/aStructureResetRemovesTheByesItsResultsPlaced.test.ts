import { CONSOLATION_RESERVATION_MISMATCH } from '@Query/drawDefinition/getDrawInconsistencies';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { COMPASS, FEED_IN_CHAMPIONSHIP, FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { BYE, DOUBLE_WALKOVER, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { CANNOT_RESET_STRUCTURE } from '@Constants/errorConditionConstants';

/**
 * A result can place a BYE (`byeFromPropagation`) in the structure its loser feeds: a double exit's loser is nobody,
 * and the BYE matchUp it leaves there sends a BYE on to the next structure. `resetStructure` empties the reset
 * structure's results and used to leave the BYEs they placed downstream standing, with the BYE matchUps nobody could
 * replay into.
 *
 * A reset removes the BYEs its own results placed: a BYE in the seat a loser link feeds from a matchUp whose result
 * the reset undoes, and on from a BYE matchUp that removal returns to be played. A BYE that a result elsewhere placed,
 * one placed by hand and one placed by the draw's positioning stay.
 */

type Result = [string, any];

const key = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;
const played = mocksEngine.generateOutcomeFromScoreString({ winningSide: 1, scoreString: '6-1 6-1' }).outcome;
const doubleWalkover = { matchUpStatus: DOUBLE_WALKOVER };

function generate(drawType: string, drawSize = 16) {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize, drawType }],
    setState: true,
  });
  const drawId = tournamentRecord.events?.[0]?.drawDefinitions?.[0]?.drawId;
  if (!drawId) throw new Error('draw not generated');
  return drawId;
}

const structures = (drawId: string) => tournamentEngine.getEvent({ drawId }).drawDefinition.structures;
const structureNamed = (drawId: string, name: string) =>
  structures(drawId).find((structure: any) => structure.structureName === name);
const drawMatchUps = (drawId: string) => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const at = (drawId: string, coordinate: string) => drawMatchUps(drawId).find((matchUp) => key(matchUp) === coordinate);
const byeSeats = (drawId: string, produced: boolean) =>
  structures(drawId)
    .flatMap((structure: any) =>
      (structure.positionAssignments ?? [])
        .filter((assignment: any) => assignment.bye && !!assignment.byeFromPropagation === produced)
        .map((assignment: any) => `${structure.structureName}|${assignment.drawPosition}`),
    )
    .sort((a: string, b: string) => a.localeCompare(b, undefined, { numeric: true }));
const findings = (drawId: string) => tournamentEngine.getDrawInconsistencies({ drawId }).inconsistencies ?? [];
const mismatches = (drawId: string) =>
  findings(drawId).filter((finding: any) => finding.issueType === CONSOLATION_RESERVATION_MISMATCH);

function enter(drawId: string, results: Result[]) {
  for (const [coordinate, outcome] of results) {
    const matchUp = at(drawId, coordinate);
    const result = tournamentEngine.setMatchUpStatus({ matchUpId: matchUp.matchUpId, drawId, outcome });
    expect(result.success).toEqual(true);
  }
}

/**
 * `before` are results outside the reset structure, `own` its results. After the reset the draw holds exactly the BYEs
 * it held before `own` were entered; replaying `own` places the same BYEs again.
 */
function resetAndReplay({
  drawId,
  before,
  own,
  reset,
}: {
  drawId: string;
  before: Result[];
  own: Result[];
  reset: string;
}) {
  enter(drawId, before);
  const producedBefore = byeSeats(drawId, true);
  const kept = byeSeats(drawId, false);
  enter(drawId, own);
  const produced = byeSeats(drawId, true);
  expect(findings(drawId)).toEqual([]);

  const result = tournamentEngine.resetStructure({ drawId, structureId: structureNamed(drawId, reset).structureId });
  expect(result.success).toEqual(true);

  expect(byeSeats(drawId, true)).toEqual(producedBefore);
  expect(byeSeats(drawId, false)).toEqual(kept);
  expect(mismatches(drawId)).toEqual([]);
  expect(findings(drawId)).toEqual([]);
  for (const [coordinate] of own) expect(at(drawId, coordinate).matchUpStatus).toEqual(TO_BE_PLAYED);

  enter(drawId, own);
  expect(byeSeats(drawId, true)).toEqual(produced);
  expect(byeSeats(drawId, false)).toEqual(kept);
  expect(mismatches(drawId)).toEqual([]);
  expect(findings(drawId)).toEqual([]);
  return { producedBefore, produced };
}

const eastFirstRound = (positions: number[]): Result[] => positions.map((p) => [`East|1|${p}`, played]);
const westDoubleExits: Result[] = [
  ['West|1|1', doubleWalkover],
  ['West|1|2', doubleWalkover],
];

describe('resetStructure removes the BYEs its own results placed', () => {
  it('COMPASS 16: the BYEs a West double exit placed downstream go with it', () => {
    const drawId = generate(COMPASS);
    const { producedBefore, produced } = resetAndReplay({
      before: eastFirstRound([1, 2, 3, 4, 5, 6, 7, 8]),
      own: westDoubleExits,
      reset: 'West',
      drawId,
    });
    expect(producedBefore).toEqual([]);
    expect(produced).toEqual(expect.arrayContaining(['South|1', 'South|2', 'Southwest|1', 'Southeast|1']));
    expect(byeSeats(drawId, true)).toEqual(produced);
  });

  it('COMPASS 16: the BYEs an East double exit placed stay, in West and beyond it', () => {
    const drawId = generate(COMPASS);
    const { producedBefore, produced } = resetAndReplay({
      before: [...eastFirstRound([1, 2, 3, 4, 5, 6, 7]), ['East|1|8', doubleWalkover]],
      own: westDoubleExits,
      reset: 'West',
      drawId,
    });
    // East's double exit placed BYEs in West, and the BYE matchUp there placed one in South, which went on to Southeast
    expect(producedBefore).toEqual(expect.arrayContaining(['West|8', 'South|4', 'Southeast|2']));
    expect(produced.length).toBeGreaterThan(producedBefore.length);
  });

  it('COMPASS 16: a BYE placed by hand stays, with the BYEs it sent on', () => {
    const drawId = generate(COMPASS);
    const removed = tournamentEngine.removeDrawPositionAssignment({
      structureId: structureNamed(drawId, 'East').structureId,
      replaceWithBye: true,
      drawPosition: 1,
      drawId,
    });
    expect(removed.success).toEqual(true);
    expect(byeSeats(drawId, false)).toContain('East|1');
    resetAndReplay({
      before: eastFirstRound([2, 3, 4, 5, 6, 7, 8]),
      own: [
        ['West|1|3', doubleWalkover],
        ['West|1|4', doubleWalkover],
      ],
      reset: 'West',
      drawId,
    });
    expect(byeSeats(drawId, false)).toContain('East|1');
  });

  it('COMPASS 16: refused while a structure whose BYEs it would remove holds a participant', () => {
    const drawId = generate(COMPASS);
    enter(drawId, [...eastFirstRound([1, 2, 3, 4, 5, 6, 7, 8]), ...westDoubleExits]);
    const southwest = structureNamed(drawId, 'Southwest');
    const participantId = at(drawId, 'East|1|1').sides.find((side: any) => side.sideNumber === 1).participantId;
    const placed = tournamentEngine.assignDrawPosition({
      structureId: southwest.structureId,
      drawPosition: 2,
      participantId,
      drawId,
    });
    expect(placed.success).toEqual(true);
    const produced = byeSeats(drawId, true);

    const result = tournamentEngine.resetStructure({ drawId, structureId: structureNamed(drawId, 'West').structureId });
    expect(result.error).toEqual(CANNOT_RESET_STRUCTURE);
    expect(byeSeats(drawId, true)).toEqual(produced);
  });

  it('FMLC 16: a consolation reset keeps the seats the main results reserved', () => {
    const drawId = generate(FIRST_MATCH_LOSER_CONSOLATION);
    const { producedBefore } = resetAndReplay({
      before: [
        ['Main|1|1', played],
        ['Main|1|2', played],
        ['Main|1|3', played],
        ['Main|1|4', played],
      ],
      own: [
        ['Consolation|1|1', played],
        ['Consolation|1|2', played],
      ],
      reset: 'Consolation',
      drawId,
    });
    expect(producedBefore).toEqual(['Consolation|1', 'Consolation|2']);
    // the reserved seats' matchUps are still BYEs, and the consolation winners they advanced are gone with their results
    for (const coordinate of ['Consolation|2|1', 'Consolation|2|2'])
      expect(at(drawId, coordinate).matchUpStatus).toEqual(BYE);
  });

  it('FEED_IN_CHAMPIONSHIP 16: a consolation reset keeps the BYEs a main double exit placed', () => {
    const drawId = generate(FEED_IN_CHAMPIONSHIP);
    const { producedBefore } = resetAndReplay({
      before: [['Main|1|1', doubleWalkover], ...[2, 3, 4, 5, 6, 7, 8].map((p): Result => [`Main|1|${p}`, played])],
      own: [
        ['Consolation|1|2', played],
        ['Consolation|1|3', played],
      ],
      reset: 'Consolation',
      drawId,
    });
    expect(producedBefore.length).toBeGreaterThan(0);
  });
});
