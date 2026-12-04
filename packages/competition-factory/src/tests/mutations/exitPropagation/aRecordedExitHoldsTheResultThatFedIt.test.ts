import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';
import { setSubscriptions } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { CANNOT_CHANGE_WINNING_SIDE } from '@Constants/errorConditionConstants';
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { CLEAR_SCORE, SCORE } from '@Constants/matchUpActionConstants';

/**
 * **AN EXIT RECORDED BEFORE THE OPPONENT ARRIVED HOLDS THE RESULT THAT FED ITS PARTICIPANT** (found by randomized testing).
 *
 * A DEFAULTED is recorded at `Main|2|2` against the one participant there, who came from `Main|1|3`; the opponent then
 * arrives from `Main|1|4`, takes the default and goes on to the final. A default recorded against a participant is a
 * result for them, so `Main|1|3` has a decided matchUp downstream and its winner cannot change: the flip is refused
 * with `CANNOT_CHANGE_WINNING_SIDE` and the record is untouched. It was let through as if nothing downstream were
 * decided, because the provenance the recorded exit is stamped with (naming `Main|2|2` itself) read as a carried exit.
 * The writer then took the defaulted participant back out of `Main|2|2`, found the decided matchUp full and refused
 * `ERR_EXISTING_POSITION_ASSIGNMENT` instead. SCORE stays offered (a score that keeps the winner is a correction);
 * CLEAR_SCORE is no longer offered.
 */
const drawId = 'd';
const all = () => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const at = (roundNumber: number, roundPosition: number) =>
  all().find(
    (matchUp: any) =>
      matchUp.stage === 'MAIN' && matchUp.roundNumber === roundNumber && matchUp.roundPosition === roundPosition,
  );
const record = () => JSON.stringify(tournamentEngine.getTournament().tournamentRecord);
const offered = (matchUpId: string) =>
  (tournamentEngine.matchUpActions({ drawId, matchUpId }).validActions ?? []).map((action: any) => action.type);

function expectConsistent() {
  const drawDefinition = tournamentEngine.getEvent({ drawId }).drawDefinition;
  expect(getDrawInconsistencies({ drawDefinition }).inconsistencies ?? []).toEqual([]);
  expect(tournamentEngine.getStructureInconsistencies({ drawId }).inconsistencies ?? []).toEqual([]);
  expect(getInvariantViolations({ matchUps: all(), drawDefinition })).toEqual([]);
}

function score(roundNumber: number, roundPosition: number, outcome: any) {
  const result: any = tournamentEngine.setMatchUpStatus({
    drawId,
    matchUpId: at(roundNumber, roundPosition).matchUpId,
    outcome,
  });
  expect(result.success).toEqual(true);
}

function bye(drawPosition: number) {
  const structureId = at(1, 1).structureId;
  const result: any = tournamentEngine.removeDrawPositionAssignment({
    drawId,
    structureId,
    drawPosition,
    replaceWithBye: true,
  });
  expect(result.success).toEqual(true);
}

/** the flip of `Main|1|3` is refused cleanly; SCORE stays offered, CLEAR_SCORE does not, and the draw is consistent */
function expectFlipRefused() {
  const feeder = at(1, 3);
  expect(feeder.winningSide).toEqual(2);
  expect(at(2, 2).matchUpStatus).toEqual(DEFAULTED);
  expect(at(2, 2).winningSide).toEqual(2);

  const before = record();
  const result: any = tournamentEngine.setMatchUpStatus({
    drawId,
    matchUpId: feeder.matchUpId,
    outcome: { winningSide: 1 },
  });
  expect(result.error).toEqual(CANNOT_CHANGE_WINNING_SIDE);
  expect(record()).toEqual(before);

  const cleared: any = tournamentEngine.setMatchUpStatus({
    outcome: { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } },
    matchUpId: feeder.matchUpId,
    drawId,
  });
  expect(cleared.error).toBeDefined();
  expect(record()).toEqual(before);

  const actions = offered(feeder.matchUpId);
  expect(actions).toContain(SCORE);
  expect(actions).not.toContain(CLEAR_SCORE);
  expectConsistent();
}

describe('an exit recorded before the opponent arrived holds the result that fed it', () => {
  it('SINGLE_ELIMINATION 8/7, nonRandom 1683', () => {
    setSubscriptions({});
    mocksEngine.generateTournamentRecord({
      drawProfiles: [
        {
          drawId,
          drawType: SINGLE_ELIMINATION,
          drawSize: 8,
          participantsCount: 7,
          alternatesCount: 2,
          automated: true,
        },
      ],
      startDate: '2026-04-01',
      endDate: '2026-04-07',
      nonRandom: 1683,
      setState: true,
    });
    score(1, 3, { winningSide: 2 });
    score(2, 2, { winningSide: 2, matchUpStatus: DEFAULTED }); // recorded against Main|1|3's winner, opponent to come
    score(1, 4, { winningSide: 2 }); // the opponent arrives, takes the default and goes on
    bye(4);
    score(2, 1, { winningSide: 1 });
    expectFlipRefused();
  });

  it('qualifying and main 8/5, nonRandom 1256: the opponent arrives through a BYE that replaced a qualifier', () => {
    setSubscriptions({});
    mocksEngine.generateTournamentRecord({
      drawProfiles: [
        {
          qualifyingProfiles: [{ roundTarget: 1, structureProfiles: [{ drawSize: 4, qualifyingPositions: 2 }] }],
          drawType: SINGLE_ELIMINATION,
          participantsCount: 5,
          alternatesCount: 2,
          automated: true,
          drawSize: 8,
          drawId,
        },
        { drawId: 'other', drawType: SINGLE_ELIMINATION, drawSize: 4 },
      ],
      startDate: '2026-04-01',
      endDate: '2026-04-07',
      nonRandom: 1256,
      setState: true,
    });
    score(2, 1, { winningSide: 2, matchUpStatus: WALKOVER });
    score(1, 3, { winningSide: 2 });
    bye(4);
    score(2, 2, { winningSide: 2, matchUpStatus: DEFAULTED });
    bye(8); // a BYE replaces the unfilled qualifier: the opponent arrives and takes the default
    expectFlipRefused();
  });

  it('the shortest form: no BYEs, nothing else played', () => {
    setSubscriptions({});
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawId, drawType: SINGLE_ELIMINATION, drawSize: 8 }],
      nonRandom: 1,
      setState: true,
    });
    score(1, 3, { winningSide: 2 });
    score(2, 2, { winningSide: 2, matchUpStatus: DEFAULTED });
    score(1, 4, { winningSide: 2 });
    expectFlipRefused();

    // the feeder of the side that took the default decides only who took it, and was already held by the result
    // its winner went on with; a score that keeps the winner is still accepted
    const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-3 6-4', winningSide: 2 });
    const result: any = tournamentEngine.setMatchUpStatus({ matchUpId: at(1, 3).matchUpId, outcome, drawId });
    expect(result.error).toBeUndefined();
    expect(result.success).toEqual(true);
    expect(at(1, 3).winningSide).toEqual(2);
    expectConsistent();
  });
});
