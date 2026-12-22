import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { MAIN, POSITION, QUALIFYING, ROUND_ROBIN, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { MISSING_POSITION_ASSIGNMENTS } from '@Constants/errorConditionConstants';

/*
 * resetQualifyingStructure empties a qualifying structure that has no scores. The main draw it feeds keeps the
 * places it held for qualifiers: the emptied structure is left as a qualifying placeholder, its link recording the
 * count, as a placeholder made before the qualifying draw is generated does. Before this, the count was read from
 * the emptied structure's matchUps or groups and fell to 0, so positioning the main draw placed BYEs where the
 * qualifiers belong.
 */

const QUALIFIERS = 2;

const qualifyingProfile = (drawType: string) =>
  drawType === ROUND_ROBIN
    ? { drawType, drawSize: 8, structureOptions: { groupSize: 4 } } // two groups, one qualifier each
    : { drawType, drawSize: 8, qualifyingPositions: QUALIFIERS };

function generate(qualifyingProfiles: any[]) {
  const {
    eventIds: [eventId],
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, participantsCount: 6, automated: false, qualifyingProfiles }],
    setState: true,
  });
  return { eventId, drawId };
}

const drawOf = (drawId: string) => tournamentEngine.getEvent({ drawId }).drawDefinition;

const structuresOfStage = (drawId: string, stage: string) =>
  drawOf(drawId)
    .structures.filter((structure: any) => structure.stage === stage)
    .sort((a: any, b: any) => (a.stageSequence ?? 1) - (b.stageSequence ?? 1));

const linksFrom = (drawId: string, structureId: string) =>
  drawOf(drawId).links.filter((link: any) => link.source.structureId === structureId);

function mainPlaces(eventId: string, drawId: string) {
  const [main] = structuresOfStage(drawId, MAIN);
  return {
    qualifierPositions: tournamentEngine.getEventEntrySpace({ eventId, drawId }).qualifierPositions,
    qualifiers: main.positionAssignments.filter(({ qualifier }) => qualifier).length,
    byes: main.positionAssignments.filter(({ bye }) => bye).length,
  };
}

describe('resetQualifyingStructure keeps the main draw’s places for qualifiers', () => {
  it.each([SINGLE_ELIMINATION, ROUND_ROBIN])('%s qualifying: reset, then position the main draw', (drawType) => {
    const { eventId, drawId } = generate([{ structureProfiles: [qualifyingProfile(drawType)] }]);
    const [qualifying] = structuresOfStage(drawId, QUALIFYING);
    const [main] = structuresOfStage(drawId, MAIN);
    expect(mainPlaces(eventId, drawId)).toEqual({ qualifierPositions: QUALIFIERS, qualifiers: 0, byes: 0 });

    let result: any = tournamentEngine.resetQualifyingStructure({ drawId, structureId: qualifying.structureId });
    expect(result.success).toEqual(true);

    // the link is the placeholder's: the count recorded on it, the target as it was
    expect(linksFrom(drawId, qualifying.structureId)).toEqual([
      {
        linkType: POSITION,
        source: { structureId: qualifying.structureId, qualifyingPositions: QUALIFIERS, roundNumber: 0 },
        target: { structureId: main.structureId, roundNumber: 1, feedProfile: 'DRAW' },
      },
    ]);
    expect(mainPlaces(eventId, drawId).qualifierPositions).toEqual(QUALIFIERS);

    result = tournamentEngine.automatedPositioning({ drawId, structureId: main.structureId });
    expect(result.success).toEqual(true);
    expect(mainPlaces(eventId, drawId)).toEqual({ qualifierPositions: QUALIFIERS, qualifiers: QUALIFIERS, byes: 0 });
  });

  it.each([SINGLE_ELIMINATION, ROUND_ROBIN])('%s qualifying can be generated again into the reset draw', (drawType) => {
    const { eventId, drawId } = generate([{ structureProfiles: [qualifyingProfile(drawType)] }]);
    const [qualifying] = structuresOfStage(drawId, QUALIFYING);
    let result: any = tournamentEngine.resetQualifyingStructure({ drawId, structureId: qualifying.structureId });
    expect(result.success).toEqual(true);

    result = tournamentEngine.generateDrawDefinition({
      qualifyingProfiles: [{ structureProfiles: [qualifyingProfile(drawType)] }],
      ignoreStageSpace: true,
      qualifyingOnly: true,
      eventId,
      drawId,
    });
    expect(result.success).toEqual(true);
    result = tournamentEngine.addDrawDefinition({
      eventId,
      drawDefinition: result.drawDefinition,
      allowReplacement: true,
    });
    expect(result.success).toEqual(true);

    // the placeholder is replaced, not joined: one qualifying structure, generated, delivering the same count
    const qualifyingStructures = structuresOfStage(drawId, QUALIFYING);
    expect(qualifyingStructures.length).toEqual(1);
    expect(linksFrom(drawId, qualifyingStructures[0].structureId)[0].source.roundNumber).toBeGreaterThan(0);
    expect(mainPlaces(eventId, drawId).qualifierPositions).toEqual(QUALIFIERS);
  });

  it('keeps the entry round of qualifying that feeds a later main round', () => {
    const { eventId, drawId } = generate([
      { roundTarget: 2, structureProfiles: [qualifyingProfile(SINGLE_ELIMINATION)] },
    ]);
    const [qualifying] = structuresOfStage(drawId, QUALIFYING);
    expect(linksFrom(drawId, qualifying.structureId)[0].target.roundNumber).toEqual(2);

    const result: any = tournamentEngine.resetQualifyingStructure({ drawId, structureId: qualifying.structureId });
    expect(result.success).toEqual(true);
    const [link] = linksFrom(drawId, qualifying.structureId);
    expect(link.target.roundNumber).toEqual(2);
    expect(link.source.qualifyingPositions).toEqual(QUALIFIERS);
    expect(mainPlaces(eventId, drawId).qualifierPositions).toEqual(QUALIFIERS);
  });

  it('a pre-qualifying stage keeps the places it holds in the next qualifying stage', () => {
    const { eventId, drawId } = generate([
      {
        structureProfiles: [
          { stageSequence: 1, drawSize: 16, qualifyingPositions: 4 },
          { stageSequence: 2, drawSize: 8, qualifyingPositions: QUALIFIERS },
        ],
      },
    ]);
    const [preQualifying, qualifying] = structuresOfStage(drawId, QUALIFYING);
    const result: any = tournamentEngine.resetQualifyingStructure({ drawId, structureId: preQualifying.structureId });
    expect(result.success).toEqual(true);

    const [link] = linksFrom(drawId, preQualifying.structureId);
    expect(link).toMatchObject({
      linkType: POSITION,
      source: { qualifyingPositions: 4, roundNumber: 0 },
      target: { structureId: qualifying.structureId, roundNumber: 1 },
    });
    // the next stage, and what it holds in the main draw, are untouched
    expect(linksFrom(drawId, qualifying.structureId)[0].source.roundNumber).toBeGreaterThan(0);
    expect(mainPlaces(eventId, drawId).qualifierPositions).toEqual(QUALIFIERS);
  });

  it('with two qualifying structures, only the reset one becomes a placeholder', () => {
    const { eventId, drawId } = generate([
      { structureProfiles: [{ drawSize: 8, qualifyingPositions: 1 }] },
      { structureProfiles: [{ drawSize: 4, qualifyingPositions: 1 }] },
    ]);
    const [first, second] = drawOf(drawId).structures.filter((structure: any) => structure.stage === QUALIFYING);
    expect(mainPlaces(eventId, drawId).qualifierPositions).toEqual(2);

    const result: any = tournamentEngine.resetQualifyingStructure({ drawId, structureId: first.structureId });
    expect(result.success).toEqual(true);
    expect(linksFrom(drawId, first.structureId)[0].source).toMatchObject({ roundNumber: 0, qualifyingPositions: 1 });
    expect(linksFrom(drawId, second.structureId)[0].source.roundNumber).toBeGreaterThan(0);
    expect(mainPlaces(eventId, drawId).qualifierPositions).toEqual(2);
  });

  it('resetting a placeholder again keeps its count', () => {
    const { eventId, drawId } = generate([{ structureProfiles: [qualifyingProfile(SINGLE_ELIMINATION)] }]);
    const [qualifying] = structuresOfStage(drawId, QUALIFYING);
    let result: any = tournamentEngine.resetQualifyingStructure({ drawId, structureId: qualifying.structureId });
    expect(result.success).toEqual(true);
    // the structure is now a placeholder; resetting it again reads the count its link records
    result = tournamentEngine.resetQualifyingStructure({ drawId, structureId: qualifying.structureId });
    expect(result.success).toEqual(true);
    expect(linksFrom(drawId, qualifying.structureId)[0].source.qualifyingPositions).toEqual(QUALIFIERS);
    expect(mainPlaces(eventId, drawId).qualifierPositions).toEqual(QUALIFIERS);
  });

  it('a reset refused for scores leaves the link as it was', () => {
    const { drawId } = generate([{ structureProfiles: [qualifyingProfile(SINGLE_ELIMINATION)] }]);
    let [qualifying] = structuresOfStage(drawId, QUALIFYING);
    let result: any = tournamentEngine.automatedPositioning({ drawId, structureId: qualifying.structureId });
    expect(result.success).toEqual(true);
    [qualifying] = structuresOfStage(drawId, QUALIFYING);
    const linksBefore = linksFrom(drawId, qualifying.structureId);
    const { matchUpId } = qualifying.matchUps.find(({ roundNumber }) => roundNumber === 1);
    const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
    result = tournamentEngine.setMatchUpStatus({ outcome, matchUpId, drawId });
    expect(result.success).toEqual(true);

    result = tournamentEngine.resetQualifyingStructure({ drawId, structureId: qualifying.structureId });
    expect(result.error).toBeDefined();
    expect(linksFrom(drawId, qualifying.structureId)).toEqual(linksBefore);
  });
});

describe('automatedPositioning refuses a structure with no positions', () => {
  it.each([SINGLE_ELIMINATION, ROUND_ROBIN])('an emptied %s qualifying structure returns an error', (drawType) => {
    const { drawId } = generate([{ structureProfiles: [qualifyingProfile(drawType)] }]);
    const [qualifying] = structuresOfStage(drawId, QUALIFYING);
    let result: any = tournamentEngine.resetQualifyingStructure({ drawId, structureId: qualifying.structureId });
    expect(result.success).toEqual(true);
    const before = JSON.stringify(drawOf(drawId));

    result = tournamentEngine.automatedPositioning({ drawId, structureId: qualifying.structureId });
    expect(result.error).toEqual(MISSING_POSITION_ASSIGNMENTS);
    expect(JSON.stringify(drawOf(drawId))).toEqual(before);
  });
});
