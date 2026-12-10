import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { getTournamentRecords } from '@Global/state/globalState';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { DEFAULTED, DOUBLE_DEFAULT, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { MISSING_DRAW_POSITIONS } from '@Constants/errorConditionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { TEAM } from '@Constants/eventConstants';

/**
 * A LINE UNDER A DUAL HOLDING NO DRAWPOSITIONS, WHERE THE SCORING POLICY DOES NOT REQUIRE PARTICIPANTS (§ 2 row 24,
 * `lineDirectsUnfedDual`). A dual with no drawPositions holds no team, so its lines name nobody and a result there is
 * refused as a result for nobody (row 6) or as one won by a side holding no team (row 33). A policy with
 * `requireParticipantsForScoring: false` waives both, and the line reaches row 24: a line that would direct the dual,
 * correct its own stored winner, or hand a decided dual to the other side is refused before the first write; a line
 * whose dual is scored by hand, or that changes nothing the dual directs, is written.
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
const decide = (matchUpId: string, outcome: any): any =>
  tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome });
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

function expectRefused(matchUpId: string, outcome: any) {
  const before = stored();
  expect(decide(matchUpId, outcome).error?.code).toEqual(MISSING_DRAW_POSITIONS.code);
  expect(stored()).toEqual(before);
}

describe('a line under a dual holding no drawPositions, participants not required', () => {
  it('is written where it directs nothing: one line of two, the dual undecided', () => {
    const { lineIds } = unfedFinal();
    expect(decide(lineIds[0], won(1)).success).toEqual(true);
  });

  it('is refused where it would decide the dual', () => {
    const { lineIds } = unfedFinal();
    expect(decide(lineIds[0], won(1)).success).toEqual(true);
    expectRefused(lineIds[1], won(1));
  });

  it('is refused where it corrects its own stored winner', () => {
    const { lineIds } = unfedFinal();
    expect(decide(lineIds[0], won(1)).success).toEqual(true);
    expectRefused(lineIds[0], won(2));
  });

  it('is refused where it hands a decided dual to the other side', () => {
    const { dualId, lineIds } = unfedFinal();
    expect(decide(lineIds[0], won(1)).success).toEqual(true);
    plantDual(dualId, { winningSide: 2 });
    expectRefused(lineIds[1], won(1));
  });

  it('is written under a dual scored by hand, which is not tallied', () => {
    const { dualId, lineIds } = unfedFinal();
    expect(decide(lineIds[0], won(1)).success).toEqual(true);
    plantDual(dualId, { disableAutoCalc: true });
    expect(decide(lineIds[1], won(1)).success).toEqual(true);
    expect(final().winningSide).toBeUndefined();
  });
});
