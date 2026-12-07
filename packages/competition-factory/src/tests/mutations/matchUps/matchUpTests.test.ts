import { generateDrawTypeAndModifyDrawDefinition } from '@Assemblies/generators/drawDefinitions/generateDrawTypeAndModifyDrawDefinition';
import { newDrawDefinition } from '@Assemblies/generators/drawDefinitions/newDrawDefinition';
import { applyMatchUpFormat } from '@Mutate/matchUps/matchUpFormat/applyMatchUpFormat';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { getStructureMatchUps } from '@Query/structure/getStructureMatchUps';
import { populateDrawTopology } from '@Tests/helpers/populateDrawTopology';
import { getMatchUpType } from '@Query/matchUp/getMatchUpType';
import { getDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { findDrawMatchUp } from '@Acquire/findDrawMatchUp';
import { getDrawStructures } from '@Acquire/findStructure';
import { mocksEngine } from '@Assemblies/engines/mock';
import { tournamentEngine } from '@Engines/syncEngine';
import { defined } from '@Tests/helpers/defined';
import { expect, it } from 'vitest';

// constants and types
import { MAIN, ROUND_ROBIN, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { DrawDefinition } from '@Types/tournamentTypes';
import { TEAM_EVENT } from '@Constants/eventConstants';
import { SINGLES } from '@Constants/matchUpTypes';
import {
  INVALID_EVENT_TYPE,
  INVALID_MATCHUP,
  MATCHUP_NOT_FOUND,
  MISSING_DRAW_DEFINITION,
  MISSING_MATCHUP_FORMAT,
  STRUCTURE_NOT_FOUND,
  UNRECOGNIZED_MATCHUP_FORMAT,
} from '@Constants/errorConditionConstants';

// a tiebreak at time decides the set: an elimination draw refuses a format that can end level (spec § 9.7)
const FORMAT_TIMED_10_1 = 'SET1-S:T10/TB7';

it('can return matchUps from an SINGLE_ELIMINATION structure', () => {
  const drawDefinition: DrawDefinition = newDrawDefinition();
  const structure = generateDrawTypeAndModifyDrawDefinition({
    drawType: SINGLE_ELIMINATION,
    drawDefinition,
    drawSize: 16,
  })?.structures?.[0];
  const { matchUps } = getAllStructureMatchUps({ structure, inContext: true });
  expect(matchUps.length).toEqual(15);
  const { upcomingMatchUps } = getStructureMatchUps({
    requireParticipants: false,
    structure,
  });
  expect(upcomingMatchUps?.length).toEqual(8);

  const { matchUpType } = getMatchUpType({
    matchUp: matchUps[0],
  });
  expect(matchUpType).toEqual(SINGLES);
});

it('matchUps returned with context cannot modify original', () => {
  const drawDefinition: DrawDefinition = newDrawDefinition();
  populateDrawTopology({
    drawType: SINGLE_ELIMINATION,
    drawDefinition,
    drawSize: 16,
  });
  const { drawId } = drawDefinition;
  const {
    structures: [structure],
  } = getDrawStructures({ drawDefinition, stage: MAIN });
  const { structureId } = structure;
  const { matchUps } = getAllStructureMatchUps({ structure });

  // no matchUp should include a drawId
  matchUps.forEach((matchUp) => expect('drawId' in matchUp ? matchUp.drawId : undefined).toEqual(undefined));

  const matchUp = matchUps[0];
  const { matchUpId } = matchUp;

  // refetch the drawDefintion after the modification has been made
  let { matchUp: retrievedMatchUp } = findDrawMatchUp({
    drawDefinition,
    matchUpId,
  });
  expect(retrievedMatchUp && 'drawId' in retrievedMatchUp ? retrievedMatchUp.drawId : undefined).toEqual(undefined);
  expect(retrievedMatchUp && 'structureId' in retrievedMatchUp ? retrievedMatchUp.structureId : undefined).toEqual(
    undefined,
  );

  // retrieve matchUp with context and add an attribute
  const { matchUp: contextMatchUp } = findDrawMatchUp({
    drawDefinition,
    matchUpId,
    inContext: true,
  });
  if (contextMatchUp) contextMatchUp.notes = 'newAttribute';

  // contextMatchUp should include drawId and structureId
  expect(contextMatchUp?.drawId).toEqual(drawId);
  expect(contextMatchUp?.structureId).toEqual(structureId);

  // retrieve matchUp from drawDefinition
  // newAttribute should not be present with no context added
  ({ matchUp: retrievedMatchUp } = findDrawMatchUp({
    drawDefinition,
    matchUpId,
  }));
  expect(retrievedMatchUp?.notes).toEqual(undefined);
  expect(retrievedMatchUp && 'drawId' in retrievedMatchUp ? retrievedMatchUp.drawId : undefined).toEqual(undefined);
  expect(retrievedMatchUp && 'structureId' in retrievedMatchUp ? retrievedMatchUp.structureId : undefined).toEqual(
    undefined,
  );
});

it('can return matchUps from a ROUND_ROBIN structure', () => {
  const drawType = ROUND_ROBIN;
  const drawDefinition: DrawDefinition = newDrawDefinition();
  const structure = populateDrawTopology({
    drawDefinition,
    drawSize: 16,
    drawType,
  }).structures?.[0];
  const { matchUps } = getAllStructureMatchUps({ structure });
  expect(matchUps.length).toEqual(24);
  const { upcomingMatchUps } = getStructureMatchUps({
    requireParticipants: false,
    structure,
  });
  expect(upcomingMatchUps?.length).toEqual(24);
  const { upcomingMatchUps: filteredActiveMatchUps } = getStructureMatchUps({
    matchUpFilters: { roundNumbers: [1] },
    requireParticipants: false,
    structure,
  });
  expect(filteredActiveMatchUps?.length).toEqual(8);

  const allDrawMatchUps = getDrawMatchUps({
    requireParticipants: false,
    inContext: true,
    drawDefinition,
  });

  expect(allDrawMatchUps?.upcomingMatchUps?.length).toEqual(24);
  expect(allDrawMatchUps?.pendingMatchUps?.length).toEqual(0);
  expect(allDrawMatchUps?.completedMatchUps?.length).toEqual(0);
});

it('can set matchUpFormat', () => {
  const drawDefinition: DrawDefinition = newDrawDefinition();
  const structure = populateDrawTopology({
    drawType: SINGLE_ELIMINATION,
    drawDefinition,
    drawSize: 16,
  })?.structures?.[0];
  const { matchUps } = getAllStructureMatchUps({ structure });
  expect(matchUps.length).toEqual(15);
  const { upcomingMatchUps } = getStructureMatchUps({
    requireParticipants: false,
    structure,
  });

  const matchUpFormat = FORMAT_TIMED_10_1;
  const matchUp = upcomingMatchUps?.[0];
  expect(matchUp?.matchUpFormat).toEqual(undefined);

  const matchUpId = matchUp?.matchUpId as string;
  let result = applyMatchUpFormat({
    drawDefinition,
    matchUpFormat,
    matchUpId,
  });
  expect(result.success).toEqual(true);

  result = applyMatchUpFormat({
    drawDefinition,
    matchUpFormat,
  });
  expect(result.success).toEqual(true);

  const { matchUp: modifiedMatchUp } = findDrawMatchUp({
    drawDefinition,
    matchUpId,
  });
  expect(modifiedMatchUp?.matchUpFormat).toEqual(matchUpFormat);

  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
  // @ts-ignore
  result = applyMatchUpFormat({ drawDefinition, matchUpId });
  expect(result.error).toEqual(MISSING_MATCHUP_FORMAT);

  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
  // @ts-ignore
  result = applyMatchUpFormat({
    matchUpId: 'bogus matchUpId',
    matchUpFormat,
  });
  expect(result.error).toEqual(MISSING_DRAW_DEFINITION);
  result = applyMatchUpFormat({
    matchUpId: 'bogus matchUpId',
    drawDefinition,
    matchUpFormat,
  });
  expect(result.error).toEqual(MATCHUP_NOT_FOUND);
  result = applyMatchUpFormat({
    structureId: 'bogus structureId',
    drawDefinition,
    matchUpFormat,
  });
  expect(result.error).toEqual(STRUCTURE_NOT_FOUND);
  result = applyMatchUpFormat({
    structureId: structure?.structureId,
    drawDefinition,
    matchUpFormat,
  });
  expect(result.success).toEqual(true);
  result = applyMatchUpFormat({
    // @ts-expect-error possibly undefined param
    structureIds: [structure?.structureId],
    drawDefinition,
    matchUpFormat,
  });
  expect(result.success).toEqual(true);
  result = applyMatchUpFormat({
    structureIds: ['bogus structureId'],
    drawDefinition,
    matchUpFormat,
  });
  expect(result.error).toEqual(STRUCTURE_NOT_FOUND);
  result = applyMatchUpFormat({
    structureId: structure?.structureId,
    matchUpFormat: 'bogus format',
    drawDefinition,
  });
  expect(result.error).toEqual(UNRECOGNIZED_MATCHUP_FORMAT);

  // @ts-expect-error missing params
  result = applyMatchUpFormat({
    structureId: structure?.structureId,
    matchUpFormat,
  });
  expect(result.error).toEqual(MISSING_DRAW_DEFINITION);
});

it('throws error when setting matchUpFormat on TEAM events', () => {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId: 'did', drawSize: 4, idPrefix: 'match', eventType: TEAM_EVENT }],
    setState: true,
  });

  const eventResult = tournamentEngine.getEvent({ drawId: 'did' });
  const drawDefinition = defined(eventResult.drawDefinition, 'drawDefinition');
  const event = defined(eventResult.event, 'event');
  const structureId = defined(drawDefinition.structures, 'structures')[0].structureId;

  expect(event.eventType).toEqual(TEAM_EVENT);

  let result = applyMatchUpFormat({
    matchUpFormat: FORMAT_TIMED_10_1,
    drawDefinition,
    structureId,
    event,
  });
  expect(result.error).toEqual(INVALID_EVENT_TYPE);

  result = applyMatchUpFormat({
    matchUpFormat: FORMAT_TIMED_10_1,
    structureIds: [structureId],
    drawDefinition,
    event,
  });
  expect(result.error).toEqual(INVALID_EVENT_TYPE);

  result = applyMatchUpFormat({
    matchUpFormat: FORMAT_TIMED_10_1,
    matchUpId: 'match-1-1',
    drawDefinition,
  });
  expect(result.error).toEqual(INVALID_MATCHUP);

  result = applyMatchUpFormat({
    matchUpFormat: FORMAT_TIMED_10_1,
    matchUpId: 'match-x-y',
    drawDefinition,
  });
  expect(result.error).toEqual(MATCHUP_NOT_FOUND);

  result = applyMatchUpFormat({
    structureId: 'bogusStructureId',
    matchUpFormat: FORMAT_TIMED_10_1,
    drawDefinition,
  });
  expect(result.error).toEqual(STRUCTURE_NOT_FOUND);

  result = applyMatchUpFormat({
    structureIds: ['bogusStructureId'],
    matchUpFormat: FORMAT_TIMED_10_1,
    drawDefinition,
  });
  expect(result.error).toEqual(STRUCTURE_NOT_FOUND);
});
