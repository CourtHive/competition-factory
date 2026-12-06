import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { MAIN, QUALIFYING, ROUND_ROBIN, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { EXISTING_STAGE } from '@Constants/errorConditionConstants';
import { DIRECT_ACCEPTANCE } from '@Constants/entryStatusConstants';
import { SINGLES_EVENT } from '@Constants/eventConstants';

describe('draw topology', () => {
  it('keeps the link between two qualifying stages when MAIN is generated after them', () => {
    const result = mocksEngine.generateTournamentRecord({ participantsProfile: { participantsCount: 40 } });
    tournamentEngine.setState(result.tournamentRecord);
    const eventId = tournamentEngine.addEvent({ event: { eventName: 'Q', eventType: SINGLES_EVENT } }).event.eventId;
    const participantIds = tournamentEngine.getParticipants().participants.map((p: any) => p.participantId);
    tournamentEngine.addEventEntries({ participantIds: participantIds.slice(0, 16), entryStage: QUALIFYING, eventId });
    tournamentEngine.addEventEntries({ participantIds: participantIds.slice(16, 28), entryStage: MAIN, eventId });
    const entries = tournamentEngine.getEvent({ eventId }).event.entries;

    const qualifying: any = tournamentEngine.generateDrawDefinition({
      drawEntries: entries.filter((e: any) => e.entryStage === QUALIFYING && e.entryStatus === DIRECT_ACCEPTANCE),
      qualifyingProfiles: [
        {
          structureProfiles: [
            { stageSequence: 1, drawSize: 16, qualifyingPositions: 8, drawType: SINGLE_ELIMINATION },
            { stageSequence: 2, drawSize: 8, qualifyingPositions: 4, drawType: SINGLE_ELIMINATION },
          ],
        },
      ],
      qualifyingOnly: true,
      ignoreStageSpace: true,
      eventId,
    });
    expect(qualifying.success).toEqual(true);
    const q = qualifying.drawDefinition;
    const qStructureIds = new Set(
      q.structures.filter((s: any) => s.stage === QUALIFYING).map((s: any) => s.structureId),
    );
    const betweenQualifying = (links: any[]) =>
      links.filter((l) => qStructureIds.has(l.source.structureId) && qStructureIds.has(l.target.structureId));
    expect(betweenQualifying(q.links)).toHaveLength(1);
    tournamentEngine.addDrawDefinition({ eventId, drawDefinition: q });

    const main: any = tournamentEngine.generateDrawDefinition({
      drawEntries: entries.filter((e: any) => e.entryStage === MAIN),
      qualifyingPlaceholder: true,
      ignoreStageSpace: true,
      qualifiersCount: 4,
      drawId: q.drawId,
      drawSize: 16,
      eventId,
    });
    expect(main.success).toEqual(true);
    expect(betweenQualifying(main.drawDefinition.links)).toHaveLength(1);
  });

  it('treats a round-robin MAIN with matchUps on its groups as populated, not a placeholder', () => {
    const result = mocksEngine.generateTournamentRecord({ participantsProfile: { participantsCount: 24 } });
    tournamentEngine.setState(result.tournamentRecord);
    const eventId = tournamentEngine.addEvent({ event: { eventName: 'RR', eventType: SINGLES_EVENT } }).event.eventId;
    const participantIds = tournamentEngine.getParticipants().participants.map((p: any) => p.participantId);
    tournamentEngine.addEventEntries({ participantIds: participantIds.slice(0, 8), entryStage: QUALIFYING, eventId });
    tournamentEngine.addEventEntries({ participantIds: participantIds.slice(8, 14), entryStage: MAIN, eventId });
    const entries = tournamentEngine.getEvent({ eventId }).event.entries;

    const qualifying: any = tournamentEngine.generateDrawDefinition({
      drawEntries: entries.filter((e: any) => e.entryStage === QUALIFYING && e.entryStatus === DIRECT_ACCEPTANCE),
      qualifyingProfiles: [{ structureProfiles: [{ drawSize: 8, qualifyingPositions: 2 }] }],
      qualifyingOnly: true,
      ignoreStageSpace: true,
      eventId,
    });
    expect(qualifying.success).toEqual(true);
    const drawId = qualifying.drawDefinition.drawId;
    tournamentEngine.addDrawDefinition({ eventId, drawDefinition: qualifying.drawDefinition });

    const mainParams = {
      drawEntries: entries.filter((e: any) => e.entryStage === MAIN),
      qualifyingPlaceholder: true,
      ignoreStageSpace: true,
      drawType: ROUND_ROBIN,
      qualifiersCount: 2,
      drawSize: 8,
      eventId,
      drawId,
    };
    const roundRobinMain: any = tournamentEngine.generateDrawDefinition(mainParams);
    expect(roundRobinMain.success).toEqual(true);
    const main = roundRobinMain.drawDefinition.structures.find((s: any) => s.stage === MAIN);
    expect(main.matchUps ?? []).toHaveLength(0);
    expect(main.structures.flatMap((group: any) => group.matchUps).length).toBeGreaterThan(0);
    let r: any = tournamentEngine.deleteDrawDefinitions({ eventId, drawIds: [drawId] });
    expect(r.success).toEqual(true);
    r = tournamentEngine.addDrawDefinition({ eventId, drawDefinition: roundRobinMain.drawDefinition });
    expect(r.success).toEqual(true);

    const regenerated: any = tournamentEngine.generateDrawDefinition(mainParams);
    expect(regenerated.error).toEqual(EXISTING_STAGE);
  });
});
