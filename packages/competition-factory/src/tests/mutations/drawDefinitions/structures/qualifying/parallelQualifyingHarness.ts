import { positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { getParticipantId } from '@Functions/global/extractors';
import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect } from 'vitest';

// constants
import { MAIN, QUALIFYING, QUALIFYING_GROUP_OPERATOR } from '@Constants/drawDefinitionConstants';

/** A tournament whose one event has `main` MAIN entries and `qualifying` QUALIFYING entries. */
export function setupEvent({ main = 24, qualifying = 24, spare = 0 } = {}) {
  mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount: main + qualifying + spare },
    setState: true,
  });
  const participantIds: string[] = tournamentEngine.getParticipants().participants.map(getParticipantId);
  const { event } = tournamentEngine.addEvent({ event: { eventName: 'Parallel qualifying' } });
  const eventId: string = event.eventId;
  const mainIds = participantIds.slice(0, main);
  const qualifyingIds = participantIds.slice(main, main + qualifying);
  const spareIds = participantIds.slice(main + qualifying);
  tournamentEngine.addEventEntries({ eventId, participantIds: mainIds });
  tournamentEngine.addEventEntries({ eventId, participantIds: qualifyingIds, entryStage: QUALIFYING });
  return { eventId, mainIds, qualifyingIds, spareIds };
}

export const profile = (drawSize: number, qualifyingPositions: number, extra: any = {}) => ({
  structureProfiles: [{ drawSize, qualifyingPositions }],
  ...extra,
});

/** Generates and adds a draw with parallel qualifying structures; OPERATOR leaves them unpositioned. */
export function addParallelDraw(eventId: string, params: any = {}) {
  let result: any = tournamentEngine.generateDrawDefinition({
    qualifyingProfiles: [profile(16, 4), profile(8, 4)],
    drawSize: 32,
    eventId,
    ...params,
  });
  expect(result.success).toEqual(true);
  const drawId: string = result.drawDefinition.drawId;
  result = tournamentEngine.addDrawDefinition({ drawDefinition: result.drawDefinition, eventId });
  expect(result.success).toEqual(true);
  return { drawId };
}

export const operatorDraw = (eventId: string, params: any = {}) =>
  addParallelDraw(eventId, { qualifyingGroupMethod: QUALIFYING_GROUP_OPERATOR, ...params });

export const drawOf = (drawId: string) => tournamentEngine.getEvent({ drawId }).drawDefinition;

/** The draw's QUALIFYING structures that hold matchUps, in generation order. */
export const qualifyingStructures = (drawId: string) =>
  drawOf(drawId).structures.filter((structure: any) => structure.stage === QUALIFYING);

export const mainStructure = (drawId: string) =>
  drawOf(drawId).structures.find((structure: any) => structure.stage === MAIN);

export const structureOf = (drawId: string, structureId: string) =>
  drawOf(drawId).structures.find((structure: any) => structure.structureId === structureId);

/** The participants positioned in a structure (a ROUND_ROBIN container holds its assignments in its groups). */
export const positioned = (structure: any): string[] =>
  [structure, ...(structuresOf(structure) ?? [])]
    .flatMap((member) => positionAssignmentsOf(member) ?? [])
    .map(({ participantId }) => participantId)
    .filter((participantId): participantId is string => !!participantId);

export const positionedIn = (drawId: string, structureId: string) => positioned(structureOf(drawId, structureId));

/** Completes every matchUp of a structure that has both sides, side 1 winning, round after round. */
export function completeStructure(drawId: string, structureId: string) {
  const outcome = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 }).outcome;
  for (let pass = 0; pass < 6; pass++) {
    const { matchUps } = tournamentEngine.allTournamentMatchUps({
      matchUpFilters: { drawIds: [drawId], structureIds: [structureId] },
    });
    for (const matchUp of matchUps) {
      if (matchUp.winningSide || !matchUp.sides?.every((side: any) => side.participantId)) continue;
      const result: any = tournamentEngine.setMatchUpStatus({ drawId, matchUpId: matchUp.matchUpId, outcome });
      expect(result.success).toEqual(true);
    }
  }
}

/** The winners of a structure's `roundNumber`. */
export const winnersOf = (drawId: string, structureId: string, roundNumber: number): string[] =>
  tournamentEngine
    .allTournamentMatchUps({
      matchUpFilters: { drawIds: [drawId], structureIds: [structureId], roundNumbers: [roundNumber] },
    })
    .matchUps.filter((matchUp: any) => matchUp.winningSide)
    .map((matchUp: any) => matchUp.sides.find((side: any) => side.sideNumber === matchUp.winningSide).participantId);
