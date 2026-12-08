import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { AD_HOC, ITEM } from '@Constants/drawDefinitionConstants';
import { SINGLES_EVENT, TEAM_EVENT } from '@Constants/eventConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';

function editStoredEvent(eventId: string, edit: (event: any) => void) {
  const record = tournamentEngine.getTournament().tournamentRecord;
  edit(record.events.find((e: any) => e.eventId === eventId));
  tournamentEngine.setState(record);
}

describe('removing an ad hoc round', () => {
  it('moves the rubbers of a renumbered team dual with it', () => {
    const {
      tournamentRecord,
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({
      eventProfiles: [{ eventType: TEAM_EVENT, participantsProfile: { participantsCount: 4 } }],
    });
    tournamentEngine.setState(tournamentRecord);
    const drawDefinition = tournamentEngine.generateDrawDefinition({
      drawType: AD_HOC,
      automated: true,
      roundsCount: 2,
      eventId,
    }).drawDefinition;
    expect(tournamentEngine.addDrawDefinition({ drawDefinition, eventId }).success).toEqual(true);
    const { drawId } = drawDefinition;
    const structureId = drawDefinition.structures[0].structureId;
    // an imported record can store each rubber's round with it
    editStoredEvent(eventId, (event) => {
      for (const dual of event.drawDefinitions[0].structures[0].matchUps) {
        for (const rubber of dual.tieMatchUps) rubber.roundNumber = dual.roundNumber;
      }
    });

    const result: any = tournamentEngine.removeRoundMatchUps({ drawId, structureId, roundNumber: 1 });
    expect(result.success).toEqual(true);
    expect(result.roundRemoved).toEqual(true);

    const stored = tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0].matchUps;
    expect(stored.length).toBeGreaterThan(0);
    for (const dual of stored) {
      expect(dual.roundNumber).toEqual(1);
      for (const rubber of dual.tieMatchUps) expect(rubber.roundNumber ?? 1).toEqual(1);
    }
  });

  it('removes nothing from a stored item structure without a match list instead of throwing', () => {
    const {
      tournamentRecord,
      drawIds: [drawId],
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawType: AD_HOC, drawSize: 4, automated: true }] });
    tournamentEngine.setState(tournamentRecord);
    const structureId = tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0].structureId;
    editStoredEvent(eventId, (event) => {
      const structure = event.drawDefinitions[0].structures[0];
      structure.structureType = ITEM;
      delete structure.matchUps;
    });

    const result: any = tournamentEngine.removeRoundMatchUps({ drawId, structureId, roundNumber: 1 });
    expect(result.success).toEqual(true);
    expect(result.deletedMatchUpsCount).toEqual(0);
  });
});

describe('refreshing event draw order', () => {
  function eventWithThreeDraws() {
    const {
      tournamentRecord,
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({
      eventProfiles: [
        {
          eventType: SINGLES_EVENT,
          drawProfiles: [{ drawSize: 4 }, { drawSize: 4 }, { drawSize: 4 }],
        },
      ],
    });
    tournamentEngine.setState(tournamentRecord);
    return eventId;
  }

  it('keeps ordered draws in their order around a draw that has none', () => {
    const eventId = eventWithThreeDraws();
    editStoredEvent(eventId, (event) => {
      const [a, b, c] = event.drawDefinitions;
      a.drawOrder = 3;
      delete b.drawOrder;
      c.drawOrder = 1;
      event.extensions = (event.extensions ?? []).filter((x: any) => x.name !== 'flightProfile');
      delete event.flightProfile;
    });
    const [a, b, c] = tournamentEngine.getEvent({ eventId }).event.drawDefinitions.map((d: any) => d.drawId);

    expect(tournamentEngine.refreshEventDrawOrder({ eventId }).success).toEqual(true);
    const order = Object.fromEntries(
      tournamentEngine.getEvent({ eventId }).event.drawDefinitions.map((d: any) => [d.drawId, d.drawOrder]),
    );
    expect(order[c]).toBeLessThan(order[a]);
    expect(order[b]).toEqual(3);
  });

  it('refuses a flight profile that lists one draw twice', () => {
    const eventId = eventWithThreeDraws();
    editStoredEvent(eventId, (event) => {
      const [a, b] = event.drawDefinitions.map((d: any) => d.drawId);
      const flights = [
        { drawId: a, flightNumber: 1, drawEntries: [] },
        { drawId: a, flightNumber: 2, drawEntries: [] },
        { drawId: b, flightNumber: 3, drawEntries: [] },
      ];
      event.extensions = (event.extensions ?? []).filter((x: any) => x.name !== 'flightProfile');
      event.flightProfile = { flights };
    });

    const result: any = tournamentEngine.refreshEventDrawOrder({ eventId });
    expect(result.error).toEqual(INVALID_VALUES);
  });
});

describe('deleting a draw from a published event', () => {
  it('keeps the remaining published draws published', () => {
    const {
      tournamentRecord,
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({
      eventProfiles: [{ eventType: SINGLES_EVENT, drawProfiles: [{ drawSize: 4 }, { drawSize: 4 }] }],
    });
    tournamentEngine.setState(tournamentRecord);
    const [first, second] = tournamentEngine.getEvent({ eventId }).event.drawDefinitions.map((d: any) => d.drawId);
    // a record published by an earlier version lists the published draws without per-draw details
    editStoredEvent(eventId, (event) => {
      event.timeItems = [
        ...(event.timeItems ?? []),
        {
          itemType: 'PUBLISH.STATUS',
          itemValue: { PUBLIC: { drawIds: [first, second] } },
          createdAt: new Date().toISOString(),
        },
      ];
    });

    expect(tournamentEngine.deleteDrawDefinitions({ drawIds: [first], eventId }).success).toEqual(true);

    const event = tournamentEngine.getEvent({ eventId }).event;
    const status = event.timeItems.filter((t: any) => t.itemType === 'PUBLISH.STATUS').pop().itemValue.PUBLIC;
    expect(status.drawDetails[second].publishingDetail?.published).toEqual(true);
    expect(status.drawDetails[second].published).toBeUndefined();
  });
});
