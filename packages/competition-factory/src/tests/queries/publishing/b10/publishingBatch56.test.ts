import { bulkUpdatePublishedEventIds } from '@Query/event/bulkUpdatePublishedEventIds';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants and types
import { AD_HOC, FIRST_MATCH_LOSER_CONSOLATION, MAIN, QUALIFYING } from '@Constants/drawDefinitionConstants';
import { COMPLETED, IN_PROGRESS } from '@Constants/matchUpStatusConstants';
import { PayloadProfileEnum } from '@Types/tournamentTypes';

const { STUBS } = PayloadProfileEnum;

function generate(drawProfile: any) {
  const {
    tournamentRecord,
    drawIds: [drawId],
    eventIds: [eventId],
  } = mocksEngine.generateTournamentRecord({ drawProfiles: [drawProfile] });
  tournamentEngine.setState(tournamentRecord);
  return { drawId, eventId };
}

function scoreFirstMatchUp(drawId: string, outcomeArgs: any = {}) {
  const { outcome } = mocksEngine.generateOutcomeFromScoreString({
    scoreString: '6-1 6-1',
    matchUpStatus: COMPLETED,
    winningSide: 1,
    ...outcomeArgs,
  });
  const matchUp = tournamentEngine
    .allTournamentMatchUps({ matchUpFilters: { roundNumbers: [1] } })
    .matchUps.find((m: any) => m.drawId === drawId && m.sides?.every((s: any) => s.participantId));
  const result: any = tournamentEngine.setMatchUpStatus({ matchUpId: matchUp.matchUpId, outcome, drawId });
  expect(result.success).toEqual(true);
}

function drawDataViews(drawId: string) {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const full: any = tournamentEngine.getDrawData({ drawDefinition });
  const stubs: any = tournamentEngine.getDrawData({ drawDefinition, structuresProfile: STUBS });
  return { full, stubs };
}

function drawFlags(drawInfo: any) {
  const { drawGenerated, drawActive, drawCompleted } = drawInfo;
  return { drawGenerated, drawActive, drawCompleted };
}

describe('draw status flags agree between the full and stub views', () => {
  it('a generated draw with a played matchUp is generated and active in both views', () => {
    const { drawId } = generate({ drawSize: 8 });
    scoreFirstMatchUp(drawId);
    const { full, stubs } = drawDataViews(drawId);
    expect(drawFlags(full.drawInfo)).toEqual({ drawGenerated: true, drawActive: true, drawCompleted: false });
    expect(drawFlags(stubs.drawInfo)).toEqual(drawFlags(full.drawInfo));
  });

  it('an untouched generated draw is generated and not active in both views', () => {
    const { drawId } = generate({ drawSize: 8 });
    const { full, stubs } = drawDataViews(drawId);
    expect(drawFlags(full.drawInfo)).toEqual({ drawGenerated: true, drawActive: false, drawCompleted: false });
    expect(drawFlags(stubs.drawInfo)).toEqual(drawFlags(full.drawInfo));
  });

  it('a scoreless IN_PROGRESS matchUp activates the structure in both views', () => {
    const { drawId } = generate({ drawSize: 8 });
    scoreFirstMatchUp(drawId, { scoreString: undefined, matchUpStatus: IN_PROGRESS, winningSide: undefined });
    const { full, stubs } = drawDataViews(drawId);
    expect(full.structures[0].structureActive).toEqual(true);
    expect(stubs.structures[0].structureActive).toEqual(true);
    expect(stubs.drawInfo.drawActive).toEqual(full.drawInfo.drawActive);
  });

  it('a BYE does not activate the structure in either view', () => {
    const { drawId } = generate({ drawSize: 8, participantsCount: 6 });
    const { full, stubs } = drawDataViews(drawId);
    expect(full.structures[0].structureActive).toEqual(false);
    expect(stubs.structures[0].structureActive).toEqual(false);
    expect(drawFlags(stubs.drawInfo)).toEqual(drawFlags(full.drawInfo));
  });

  it('a draw whose structure holds no matchUps is neither generated nor completed in any view', () => {
    const { drawId, eventId } = generate({ drawSize: 8 });
    const tournamentRecord = tournamentEngine.getTournament().tournamentRecord;
    tournamentRecord.events[0].drawDefinitions[0].structures[0].matchUps = [];
    tournamentEngine.setState(tournamentRecord);

    const { full, stubs } = drawDataViews(drawId);
    expect(full.drawInfo.drawGenerated).toEqual(false);
    expect(full.drawInfo.drawCompleted).toEqual(false);
    expect(full.structures[0].structureCompleted).toEqual(false);
    expect(drawFlags(stubs.drawInfo)).toEqual(drawFlags(full.drawInfo));
    expect(stubs.structures[0].structureCompleted).toEqual(false);

    const fullEvent: any = tournamentEngine.getEventData({ eventId });
    const stubEvent: any = tournamentEngine.getEventData({ eventId, drawsProfile: STUBS });
    const fullDraw = fullEvent.eventData.drawsData[0];
    const stubDraw = stubEvent.eventData.drawsData[0];
    expect({ generated: fullDraw.drawGenerated, completed: fullDraw.drawCompleted }).toEqual({
      generated: false,
      completed: false,
    });
    expect({ generated: stubDraw.drawGenerated, completed: stubDraw.drawCompleted }).toEqual({
      generated: false,
      completed: false,
    });
  });
});

describe('analyzeDraws', () => {
  it('analyzes a generated AD_HOC draw', () => {
    const { drawId } = generate({ drawType: AD_HOC, drawSize: 8, automated: true, roundsCount: 2 });
    let result: any = tournamentEngine.analyzeDraws({});
    expect(result.success).toEqual(true);
    expect(result.drawsAnalysis.drawAnalysis[drawId].matchUpsNoOutcomeCount).toEqual(8);

    scoreFirstMatchUp(drawId);
    result = tournamentEngine.analyzeDraws({});
    expect(result.success).toEqual(true);
    expect(result.drawsAnalysis.drawAnalysis[drawId].matchUpsWithWinningSideCount).toEqual(1);
  });

  it('analyzes a stored knockout whose first recorded round is two', () => {
    const { drawId } = generate({ drawSize: 8 });
    scoreFirstMatchUp(drawId);
    const tournamentRecord = tournamentEngine.getTournament().tournamentRecord;
    for (const matchUp of tournamentRecord.events[0].drawDefinitions[0].structures[0].matchUps) {
      matchUp.roundNumber += 1;
    }
    tournamentEngine.setState(tournamentRecord);

    const result: any = tournamentEngine.analyzeDraws({});
    expect(result.success).toEqual(true);
    expect(result.drawsAnalysis.canBePruned).toEqual([drawId]);
  });

  it('a MAIN with outgoing consolation links is never prunable', () => {
    const { drawId } = generate({ drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 8 });
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const mainStructureId = drawDefinition.structures.find((s: any) => s.stage === MAIN).structureId;
    expect(drawDefinition.links.filter((l: any) => l.source.structureId === mainStructureId).length).toEqual(2);
    scoreFirstMatchUp(drawId);

    const result: any = tournamentEngine.analyzeDraws({});
    expect(result.success).toEqual(true);
    expect(result.drawsAnalysis.canBePruned).toEqual([]);
  });

  it('a single elimination draw with one result remains prunable', () => {
    const { drawId } = generate({ drawSize: 8 });
    scoreFirstMatchUp(drawId);
    const result: any = tournamentEngine.analyzeDraws({});
    expect(result.drawsAnalysis.canBePruned).toEqual([drawId]);
  });
});

describe('publishEvent', () => {
  it('does not write into a stageDetails object supplied by the caller', () => {
    const { drawId, eventId } = generate({ drawSize: 8 });
    const stageDetails = { [QUALIFYING]: { published: false } };
    const result: any = tournamentEngine.publishEvent({
      drawDetails: { [drawId]: { stageDetails, stagesToAdd: [MAIN] } },
      eventId,
    });
    expect(result.success).toEqual(true);
    expect(stageDetails).toEqual({ [QUALIFYING]: { published: false } });

    const { event } = tournamentEngine.getEvent({ eventId });
    const stored = tournamentEngine.getPublishState({ eventId }).publishState?.status?.drawDetails?.[drawId];
    expect(event).toBeDefined();
    expect(stored.stageDetails[MAIN]).toEqual({ published: true });
  });
});

describe('bulkUpdatePublishedEventIds', () => {
  it('a record with no events property returns no published event ids', () => {
    const outcomes = [{ eventId: 'e1', drawId: 'd1' }];
    const tournamentRecord: any = { tournamentId: 't1' };
    let result: any = bulkUpdatePublishedEventIds({ tournamentRecord, outcomes });
    expect(result.publishedEventIds).toEqual([]);

    result = bulkUpdatePublishedEventIds({ tournamentRecord: { ...tournamentRecord, events: [] }, outcomes });
    expect(result.publishedEventIds).toEqual([]);
  });
});
