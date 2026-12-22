import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { MAIN, QUALIFYING, ROUND_ROBIN, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { SANCTIONING_CONSTRAINTS } from '@Constants/extensionConstants';
import { SINGLES_EVENT } from '@Constants/eventConstants';

/*
 * The 3.0 migration guide ("entryProfile extension removed") names the public methods that replace the
 * internal stage helpers. These tests pin each replacement it names, through the engine, so the guide
 * cannot point at a method a consumer is unable to call.
 */

const QUALIFIERS = 4;
const QUALIFYING_DRAW_SIZE = 16;
const MAIN_DRAW_SIZE = 32;

// a round robin sends one qualifier per group, whatever qualifyingPositions says: two groups of 8 send 2,
// a count that differs from the elimination's and from the main draw's request, so each case can fail alone
const qualifyingStructureProfile = (drawType: string) =>
  drawType === ROUND_ROBIN
    ? { drawType, drawSize: QUALIFYING_DRAW_SIZE, structureOptions: { groupSize: 8 } }
    : { drawType, drawSize: QUALIFYING_DRAW_SIZE, qualifyingPositions: QUALIFIERS };

const QUALIFYING_CASES = [
  { drawType: SINGLE_ELIMINATION, qualifierPositions: QUALIFIERS },
  { drawType: ROUND_ROBIN, qualifierPositions: 2 },
];

function seedEvent() {
  const {
    eventIds: [eventId],
  } = mocksEngine.generateTournamentRecord({
    eventProfiles: [{ eventType: SINGLES_EVENT, participantsProfile: { participantsCount: 20 } }],
    participantsProfile: { participantsCount: 40 },
    setState: true,
  });
  return { eventId };
}

function stageStructure(drawId: string, stage: string) {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  return drawDefinition.structures.find((structure: any) => structure.stage === stage);
}

// the main draw alone, then qualifying generated for it and attached: TMX's "add qualifying" flow
function generateMainFirst(eventId: string, drawType: string) {
  let result: any = tournamentEngine.generateDrawDefinition({ drawSize: MAIN_DRAW_SIZE, eventId });
  expect(result.success).toEqual(true);
  const { drawId } = result.drawDefinition;
  result = tournamentEngine.addDrawDefinition({ eventId, drawDefinition: result.drawDefinition });
  expect(result.success).toEqual(true);

  const targetStructureId = stageStructure(drawId, MAIN).structureId;
  const profile: any = qualifyingStructureProfile(drawType);
  result = tournamentEngine.generateQualifyingStructure({ ...profile, targetStructureId, drawId });
  expect(result.success).toEqual(true);
  result = tournamentEngine.attachQualifyingStructure({ structure: result.structure, link: result.link, drawId });
  expect(result.success).toEqual(true);
  return { drawId };
}

function generateQualifyingFirst(eventId: string, drawType: string) {
  let result: any = tournamentEngine.generateDrawDefinition({
    qualifyingProfiles: [{ structureProfiles: [qualifyingStructureProfile(drawType)] }],
    qualifyingOnly: true,
    ignoreStageSpace: true,
    eventId,
  });
  expect(result.success).toEqual(true);
  const { drawId } = result.drawDefinition;
  result = tournamentEngine.addDrawDefinition({ eventId, drawDefinition: result.drawDefinition });
  expect(result.success).toEqual(true);
  return { drawId };
}

function generateMainAfterQualifying(eventId: string, drawId: string) {
  let result: any = tournamentEngine.generateDrawDefinition({
    qualifyingPlaceholder: true,
    qualifiersCount: QUALIFIERS,
    drawSize: MAIN_DRAW_SIZE,
    ignoreStageSpace: true,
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
}

describe('migration 3.0: getEventEntrySpace replaces getQualifiersCount and getStageDrawPositionsCount', () => {
  it.each(QUALIFYING_CASES)(
    'main draw first, $drawType qualifying attached after',
    ({ drawType, qualifierPositions }) => {
      const { eventId } = seedEvent();
      const { drawId } = generateMainFirst(eventId, drawType);

      const result: any = tournamentEngine.getEventEntrySpace({ eventId, drawId });
      expect(result).toMatchObject({
        success: true,
        drawPositions: MAIN_DRAW_SIZE,
        qualifierPositions,
        qualifierPositionsBasis: 'STRUCTURE',
      });
    },
  );

  it.each(QUALIFYING_CASES)(
    '$drawType qualifying draw first, main draw generated after',
    ({ drawType, qualifierPositions }) => {
      const { eventId } = seedEvent();
      const { drawId } = generateQualifyingFirst(eventId, drawType);
      generateMainAfterQualifying(eventId, drawId);

      const result: any = tournamentEngine.getEventEntrySpace({ eventId, drawId });
      expect(result).toMatchObject({
        success: true,
        drawPositions: MAIN_DRAW_SIZE,
        qualifierPositions,
        qualifierPositionsBasis: 'STRUCTURE',
      });
    },
  );
});

describe('migration 3.0: the other public replacements the guide names', () => {
  it('getPositionAssignments gives the position count of a structure in any stage', () => {
    const { eventId } = seedEvent();
    const { drawId } = generateMainFirst(eventId, SINGLE_ELIMINATION);

    for (const [stage, drawSize] of [
      [MAIN, MAIN_DRAW_SIZE],
      [QUALIFYING, QUALIFYING_DRAW_SIZE],
    ] as const) {
      const { structureId } = stageStructure(drawId, stage);
      const result: any = tournamentEngine.getPositionAssignments({ drawId, structureId });
      expect(result.positionAssignments.length).toEqual(drawSize);
    }
  });

  it('getDrawCompositionConstraints reads sanctioned limits; an unsanctioned event is unconstrained', () => {
    const { eventId } = seedEvent();
    let result: any = tournamentEngine.getDrawCompositionConstraints({ eventId });
    expect(result.constraints).toBeUndefined();

    result = tournamentEngine.addTournamentExtension({
      extension: {
        name: SANCTIONING_CONSTRAINTS,
        value: { events: [{ eventType: SINGLES_EVENT, drawSize: 32, maxWildcards: 3, maxAlternates: 6 }] },
      },
    });
    expect(result.success).toEqual(true);
    result = tournamentEngine.getDrawCompositionConstraints({ eventId });
    expect(result.constraints).toMatchObject({ drawSize: 32, maxWildcards: 3, maxAlternates: 6 });
  });

  it('a draw accepts entries for any stage name, with or without a structure for it', () => {
    const { eventId } = seedEvent();
    let result: any = tournamentEngine.generateDrawDefinition({ drawSize: MAIN_DRAW_SIZE, eventId });
    expect(result.success).toEqual(true);
    const { drawId } = result.drawDefinition;
    result = tournamentEngine.addDrawDefinition({ eventId, drawDefinition: result.drawDefinition });
    expect(result.success).toEqual(true);
    expect(stageStructure(drawId, QUALIFYING)).toBeUndefined();

    const participantIds = tournamentEngine
      .getParticipants()
      .participants.map(({ participantId }) => participantId)
      .slice(-2);
    result = tournamentEngine.addEventEntries({ eventId, participantIds, entryStage: QUALIFYING });
    expect(result.success).toEqual(true);

    result = tournamentEngine.addDrawEntries({ eventId, drawId, participantIds, entryStage: QUALIFYING });
    expect(result.success).toEqual(true);
    result = tournamentEngine.addDrawEntries({ eventId, drawId, participantIds, entryStage: 'NOT_A_STAGE' });
    expect(result.error).toBeDefined();
  });
});
