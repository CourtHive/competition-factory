import { nextPlayable } from '@Tests/testHarness/exitPropagation/driver';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { positionTargets } from '@Query/matchUp/positionTargets';
import { hasStoredGoesTo } from '@Query/matchUps/addGoesTo';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { defined } from '@Tests/helpers/defined';
import { expect, it } from 'vitest';

// constants
import { FIRST_MATCH_LOSER_CONSOLATION, ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { BYE, DOUBLE_WALKOVER } from '@Constants/matchUpStatusConstants';

/**
 * The consolation seat that receives a BYE comes from the loser link. Both target IDs
 * can be absent throughout that placement.
 */

const storedMatchUps = (drawId: string): any[] =>
  tournamentEngine.getEvent({ drawId }).drawDefinition.structures.flatMap((structure: any) => structure.matchUps ?? []);

function generate(drawType: string, drawId: string, strip: boolean) {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType, drawSize: 8, participantsCount: 8, drawId }],
    nonRandom: 1,
  });
  let stripped = 0;
  if (strip) {
    for (const structure of defined(
      defined(defined(tournamentRecord.events, 'events')[0].drawDefinitions, 'drawDefinitions')[0].structures,
      'structures',
    )) {
      for (const matchUp of matchUpsOf(structure) ?? []) {
        if (matchUp.winnerMatchUpId || matchUp.loserMatchUpId) stripped += 1;
        delete matchUp.winnerMatchUpId;
        delete matchUp.loserMatchUpId;
      }
    }
  }
  tournamentEngine.setState(tournamentRecord);
  return stripped;
}

const drawOf = (drawId: string) => tournamentEngine.getEvent({ drawId }).drawDefinition;

it('a generated draw stores its edges, and a round robin has none to store', () => {
  generate(FIRST_MATCH_LOSER_CONSOLATION, 'intact', false);
  expect(hasStoredGoesTo({ drawDefinition: drawOf('intact') })).toEqual(true);

  generate(ROUND_ROBIN, 'groups', false);
  expect(storedMatchUps('groups').some((matchUp) => matchUp.winnerMatchUpId || matchUp.loserMatchUpId)).toEqual(false);
  expect(hasStoredGoesTo({ drawDefinition: drawOf('groups') })).toEqual(true);
});

it('a double exit places a BYE without storing the two target IDs', () => {
  const drawId = 'stripped';
  // CONTROL: there was something to strip, and it is gone
  expect(generate(FIRST_MATCH_LOSER_CONSOLATION, drawId, true)).toBeGreaterThan(0);
  expect(storedMatchUps(drawId).some((matchUp) => matchUp.winnerMatchUpId || matchUp.loserMatchUpId)).toEqual(false);
  expect(hasStoredGoesTo({ drawDefinition: drawOf(drawId) })).toEqual(false);

  const target = nextPlayable(drawId);
  const { matchUps } = tournamentEngine.allDrawMatchUps({ drawId, inContext: true });
  const links = positionTargets({
    inContextDrawMatchUps: matchUps,
    drawDefinition: drawOf(drawId),
    matchUpId: target.matchUpId,
  });
  const loserId = links.targetMatchUps?.loserMatchUp?.matchUpId;
  expect(loserId).toBeDefined();
  const result: any = tournamentEngine.setMatchUpStatus({
    outcome: { matchUpStatus: DOUBLE_WALKOVER },
    matchUpId: target.matchUpId,
    drawId,
  });
  expect(result.success).toEqual(true);

  expect(hasStoredGoesTo({ drawDefinition: drawOf(drawId) })).toEqual(false);
  const matches = storedMatchUps(drawId);
  expect(matches.find((match) => match.matchUpId === loserId)?.matchUpStatus).toBe(BYE);
  for (const match of matches) {
    expect(Object.hasOwn(match, 'winnerMatchUpId')).toBe(false);
    expect(Object.hasOwn(match, 'loserMatchUpId')).toBe(false);
  }
});
