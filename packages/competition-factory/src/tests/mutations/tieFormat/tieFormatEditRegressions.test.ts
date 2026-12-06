import { makeDeepCopy } from '@Tools/makeDeepCopy';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { DOUBLES_MATCHUP, SINGLES_MATCHUP, TEAM_MATCHUP } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';

/**
 * Regressions for tie-format edits found by a type-annotation pass.
 *
 * - Event-scope edits threw once `aggregateTieFormats()` had replaced inline tieFormats with tieFormatId references.
 * - An event-only `removeCollectionDefinition` was always refused.
 * - `resetTieFormat` reported deleted tieMatchUps from a fixed index rather than from the kept count.
 * - `collectionValueProfiles` were compared by object identity, so an equal copy counted as a change.
 * - Event-scope `orderCollectionDefinitions` returned NOT_FOUND after aggregation.
 */

const tieFormat = {
  tieFormatName: 'Custom',
  winCriteria: { valueGoal: 3 },
  collectionDefinitions: [
    {
      collectionId: 'sgl',
      collectionName: 'Singles',
      matchUpType: SINGLES_MATCHUP,
      matchUpFormat: 'SET3-S:6/TB7',
      matchUpCount: 3,
      matchUpValue: 1,
    },
    {
      collectionId: 'dbl',
      collectionName: 'Doubles',
      matchUpType: DOUBLES_MATCHUP,
      matchUpFormat: 'SET3-S:6/TB7',
      matchUpCount: 1,
      matchUpValue: 1,
    },
  ],
};

function teamTournament({ aggregate = false, drawProfiles = true } = {}) {
  const {
    tournamentRecord,
    eventIds: [eventId],
    drawIds: [drawId],
  } = drawProfiles
    ? mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4, eventType: TEAM, tieFormat }] })
    : mocksEngine.generateTournamentRecord({ eventProfiles: [{ eventType: TEAM, tieFormat }] });
  tournamentEngine.setState(tournamentRecord);

  if (aggregate) {
    const result: any = tournamentEngine.aggregateTieFormats();
    expect(result.success).toEqual(true);
    const { event } = tournamentEngine.getEvent({ eventId });
    // precondition: the event holds a reference, not an inline tieFormat
    expect(event.tieFormat).toBeUndefined();
    expect(event.tieFormatId).toBeDefined();
  }

  return { eventId, drawId };
}

function eventTieFormat(eventId: string) {
  return tournamentEngine.getTieFormat({ eventId }).tieFormat;
}

function teamMatchUps() {
  return tournamentEngine.allTournamentMatchUps({ matchUpFilters: { matchUpTypes: [TEAM_MATCHUP] } }).matchUps;
}

describe('tie-format edits', () => {
  it('event-scope modifyCollectionDefinition succeeds after aggregateTieFormats', () => {
    const { eventId } = teamTournament({ aggregate: true });

    const result: any = tournamentEngine.modifyCollectionDefinition({ eventId, collectionId: 'dbl', matchUpValue: 2 });
    expect(result.error).toBeUndefined();
    expect(result.success).toEqual(true);

    const dbl = eventTieFormat(eventId).collectionDefinitions.find((def: any) => def.collectionId === 'dbl');
    expect(dbl.matchUpValue).toEqual(2);
    for (const matchUp of teamMatchUps()) {
      const matchUpDbl = matchUp.tieFormat.collectionDefinitions.find((def: any) => def.collectionId === 'dbl');
      expect(matchUpDbl.matchUpValue).toEqual(2);
    }
  });

  it('event-only removeCollectionDefinition removes the collection from the event and its matchUps', () => {
    const { eventId } = teamTournament();

    const result: any = tournamentEngine.removeCollectionDefinition({ eventId, collectionId: 'dbl' });
    expect(result.error).toBeUndefined();
    expect(result.success).toEqual(true);

    const collectionIds = eventTieFormat(eventId).collectionDefinitions.map((def: any) => def.collectionId);
    expect(collectionIds).toEqual(['sgl']);
    for (const matchUp of teamMatchUps()) {
      expect(matchUp.tieMatchUps.some((tieMatchUp: any) => tieMatchUp.collectionId === 'dbl')).toEqual(false);
    }
  });

  it('event-only removeCollectionDefinition succeeds on an event with no draws', () => {
    const { eventId } = teamTournament({ drawProfiles: false });
    expect(teamMatchUps().length).toEqual(0);

    const result: any = tournamentEngine.removeCollectionDefinition({ eventId, collectionId: 'dbl' });
    expect(result.error).toBeUndefined();
    expect(result.success).toEqual(true);

    const collectionIds = eventTieFormat(eventId).collectionDefinitions.map((def: any) => def.collectionId);
    expect(collectionIds).toEqual(['sgl']);
  });

  it('resetTieFormat reports exactly the tieMatchUps it removed', () => {
    const { drawId } = teamTournament();
    const matchUpId = teamMatchUps()[0].matchUpId;

    let result: any = tournamentEngine.modifyCollectionDefinition({
      collectionId: 'dbl',
      matchUpCount: 5,
      matchUpId,
      drawId,
    });
    expect(result.success).toEqual(true);

    let matchUp = tournamentEngine.findMatchUp({ drawId, matchUpId }).matchUp;
    const dblIds = matchUp.tieMatchUps.filter((m: any) => m.collectionId === 'dbl').map((m: any) => m.matchUpId);
    expect(dblIds.length).toEqual(5);

    result = tournamentEngine.resetTieFormat({ drawId, matchUpId });
    expect(result.success).toEqual(true);

    matchUp = tournamentEngine.findMatchUp({ drawId, matchUpId }).matchUp;
    const keptIds = matchUp.tieMatchUps.filter((m: any) => m.collectionId === 'dbl').map((m: any) => m.matchUpId);
    expect(keptIds.length).toEqual(1);

    const removedIds = dblIds.filter((id: string) => !keptIds.includes(id));
    expect(result.deletedMatchUpIds.toSorted()).toEqual(removedIds.toSorted());
  });

  it('an equal copy of collectionValueProfiles is not a modification', () => {
    const { eventId } = teamTournament();

    const collectionValueProfiles = [
      { collectionPosition: 1, matchUpValue: 1 },
      { collectionPosition: 2, matchUpValue: 1 },
      { collectionPosition: 3, matchUpValue: 2 },
    ];
    let result: any = tournamentEngine.modifyCollectionDefinition({
      collectionValueProfiles,
      collectionId: 'sgl',
      eventId,
    });
    expect(result.success).toEqual(true);
    const before = makeDeepCopy(eventTieFormat(eventId), false, true);
    expect(before.collectionDefinitions[0].collectionValueProfiles).toEqual(collectionValueProfiles);

    // the same values in another order, as fresh objects
    result = tournamentEngine.modifyCollectionDefinition({
      collectionValueProfiles: makeDeepCopy(collectionValueProfiles, false, true).reverse(),
      tieFormatName: before.tieFormatName,
      collectionId: 'sgl',
      eventId,
    });
    expect(result.success).toEqual(true);
    expect(result.modifications ?? []).toEqual([]);
    expect(eventTieFormat(eventId)).toEqual(before);
  });

  it('event-scope orderCollectionDefinitions succeeds after aggregateTieFormats', () => {
    const { eventId } = teamTournament({ aggregate: true });

    const result: any = tournamentEngine.orderCollectionDefinitions({ eventId, orderMap: { dbl: 1, sgl: 2 } });
    expect(result.error).toBeUndefined();
    expect(result.success).toEqual(true);

    const collectionIds = eventTieFormat(eventId).collectionDefinitions.map((def: any) => def.collectionId);
    expect(collectionIds).toEqual(['dbl', 'sgl']);
    for (const matchUp of teamMatchUps()) {
      expect(matchUp.tieFormat.collectionDefinitions.map((def: any) => def.collectionId)).toEqual(['dbl', 'sgl']);
    }
  });
});
