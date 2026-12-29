import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { getTournamentRecords } from '@Global/state/globalState';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { MISSING_ASSIGNMENTS } from '@Constants/errorConditionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { TEAM } from '@Constants/eventConstants';

/**
 * A LINE UNDER A DUAL THAT HOLDS NO TEAM, WHERE THE SCORING POLICY DOES NOT REQUIRE PARTICIPANTS. A walkover or a
 * default is given to a player of a team that is there, or against one. Before any team has arrived there is nobody to
 * give it to: the call is refused with `MISSING_ASSIGNMENTS` and nothing is written, whether or not the policy requires
 * participants, and whether or not the dual is scored by hand. A line that an older version left with such a result can
 * still be cleared.
 *
 * The final holds only the produced DEFAULTED of a double default, its other semifinal decided and then cleared.
 */

const drawId = 'unfedWaived';
const policyDefinitions = { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } };

const final = (): any =>
  tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps.find((matchUp: any) => !matchUp.collectionId && matchUp.roundNumber === 2);
const semi = (roundPosition: number): any =>
  tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps.find(
      (matchUp: any) => !matchUp.collectionId && matchUp.roundNumber === 1 && matchUp.roundPosition === roundPosition,
    );
const decide = (matchUpId: string, outcome: any): any => playFixtureResult({ drawId, matchUpId, outcome });
const stored = () => JSON.stringify(getTournamentRecords());

function unfedFinal() {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, drawSize: 4, eventType: TEAM, tieFormat: resolveTieFormat('DOMINANT_DUO') }],
    policyDefinitions,
    setState: true,
  });
  generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId });
  expect(decide(semi(1).matchUpId, { matchUpStatus: DOUBLE_DEFAULT }).success).toEqual(true);
  expect(decide(semi(2).matchUpId, { winningSide: 2 }).success).toEqual(true);
  expect(decide(semi(2).matchUpId, { matchUpStatus: TO_BE_PLAYED }).success).toEqual(true);
  const dual = final();
  // CONTROL: the final holds no drawPositions and no team
  expect(dual.drawPositions?.filter(Boolean) ?? []).toEqual([]);
  expect(dual.sides.some((side: any) => side.participantId)).toEqual(false);
  return { dualId: dual.matchUpId, lineIds: dual.tieMatchUps.map((line: any) => line.matchUpId) };
}

/** a 7.x-shaped record: attributes planted on the stored final */
function plantDual(dualId: string, attributes: any) {
  const record = structuredClone(tournamentEngine.getTournament().tournamentRecord);
  const dual = record.events
    .flatMap((event: any) => event.drawDefinitions)
    .flatMap((drawDefinition: any) => drawDefinition.structures)
    .flatMap((structure: any) => structure.matchUps)
    .find((matchUp: any) => matchUp.matchUpId === dualId);
  Object.assign(dual, attributes);
  tournamentEngine.setState(record);
}

const won = (winningSide: number) => ({ matchUpStatus: DEFAULTED, winningSide });

/** a record as an older version wrote it: the line holds a default though its dual holds no team */
function plantLine(lineId: string, attributes: any) {
  const record = structuredClone(tournamentEngine.getTournament().tournamentRecord);
  const line = record.events
    .flatMap((event: any) => event.drawDefinitions)
    .flatMap((drawDefinition: any) => drawDefinition.structures)
    .flatMap((structure: any) => structure.matchUps)
    .flatMap((matchUp: any) => matchUp.tieMatchUps ?? [])
    .find((matchUp: any) => matchUp.matchUpId === lineId);
  Object.assign(line, attributes);
  tournamentEngine.setState(record);
}

function expectRefused(matchUpId: string, outcome: any) {
  const before = stored();
  expect(decide(matchUpId, outcome).error?.code).toEqual(MISSING_ASSIGNMENTS.code);
  expect(stored()).toEqual(before);
}

describe('a line under a dual holding no team, participants not required', () => {
  it.each([
    ['a default for the first side', won(1)],
    ['a default for the second side', won(2)],
    ['a walkover', { matchUpStatus: WALKOVER, winningSide: 1 }],
    ['a double default', { matchUpStatus: DOUBLE_DEFAULT }],
    ['a double walkover', { matchUpStatus: DOUBLE_WALKOVER }],
  ])('%s is refused, nothing written', (_name, outcome) => {
    const { lineIds } = unfedFinal();
    expectRefused(lineIds[0], outcome);
  });

  it('is refused under a dual scored by hand as well', () => {
    const { dualId, lineIds } = unfedFinal();
    plantDual(dualId, { disableAutoCalc: true });
    expectRefused(lineIds[0], won(1));
  });

  it('a line left with a default by an older version is refused a second one, and can be cleared', () => {
    const { lineIds } = unfedFinal();
    plantLine(lineIds[0], won(1));
    // a line that would decide or correct the dual is stopped earlier still, for the draw positions it lacks
    for (const [lineId, outcome] of [
      [lineIds[1], won(1)],
      [lineIds[0], won(2)],
    ] as const) {
      const before = stored();
      expect(decide(lineId, outcome).error).toBeDefined();
      expect(stored()).toEqual(before);
    }
    const cleared = decide(lineIds[0], { matchUpStatus: TO_BE_PLAYED });
    expect(cleared.error, JSON.stringify(cleared)).toBeUndefined();
    const line = final().tieMatchUps.find((each: any) => each.matchUpId === lineIds[0]);
    expect(line.matchUpStatus).toEqual(TO_BE_PLAYED);
    expect(line.winningSide).toBeUndefined();
  });
});
