import { generateVoluntaryConsolation } from '@Generators/drawDefinitions/drawTypes/generateVoluntaryConsolation';
import { generateRoundRobin } from '@Generators/drawDefinitions/drawTypes/roundRobin/roundRobin';
import { getRoundRobinGroupMatchUps } from '@Helpers/drawTopology/roundRobin/roundRobinGroups';
import { customLuckyDraw } from '@Generators/drawDefinitions/drawTypes/customLuckyDraw';
import { feedInMatchUps } from '@Generators/drawDefinitions/feedInMatchUps';
import { getParticipantId } from '@Functions/global/extractors';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { INVALID_DRAW_SIZE, INVALID_PARTICIPANT_IDS, INVALID_VALUES } from '@Constants/errorConditionConstants';
import { ROUND_ROBIN_WITH_PLAYOFF, VOLUNTARY_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { INDIVIDUAL } from '@Constants/participantConstants';
import { NTRP, WTN } from '@Constants/ratingConstants';
import { SINGLES } from '@Constants/eventConstants';
import { RATING } from '@Constants/scaleConstants';

function ratedEvent({ scaleName = NTRP, values }: { scaleName?: string; values: any[] }) {
  mocksEngine.generateTournamentRecord({ setState: true });
  const { event } = tournamentEngine.addEvent({ event: { eventName: 'Flighted', eventType: SINGLES } });
  const participantIds: string[] = tournamentEngine
    .getParticipants({ participantFilters: { participantTypes: [INDIVIDUAL] } })
    .participants.map(getParticipantId)
    .slice(0, values.length);
  expect(tournamentEngine.addEventEntries({ eventId: event.eventId, participantIds }).success).toEqual(true);
  participantIds.forEach((participantId, index) => {
    const scaleItem = { scaleValue: values[index], scaleName, scaleType: RATING, eventType: SINGLES };
    expect(tournamentEngine.setParticipantScaleItem({ participantId, scaleItem }).success).toEqual(true);
  });
  return { eventId: event.eventId, participantIds };
}

function setEntryScaleValues(scaleValues: Record<string, number | undefined>) {
  const { tournamentRecord } = tournamentEngine.getTournament();
  tournamentRecord.events[0].entries.forEach((entry: any) => {
    if (entry.participantId in scaleValues) entry.scaleValue = scaleValues[entry.participantId];
  });
  tournamentEngine.setState(tournamentRecord);
}

const flightEntry = (result: any, participantId: string) =>
  result.flightProfile.flights
    .flatMap((flight: any) => flight.drawEntries)
    .find((entry: any) => entry?.participantId === participantId);

describe('flight entry scale values', () => {
  const scaleAttributes = { scaleType: RATING, eventType: SINGLES, scaleName: NTRP };

  it('refreshes a stored rating to 0', () => {
    const { eventId, participantIds } = ratedEvent({ values: [0, 3, 5, 7] });
    setEntryScaleValues({ [participantIds[0]]: 9 });
    let result: any = tournamentEngine.generateFlightProfile({ eventId, flightsCount: 2, scaleAttributes });
    expect(result.success).toEqual(true);
    expect(flightEntry(result, participantIds[0]).scaleValue).toEqual(0);
  });

  it('fills a missing entry rating', () => {
    const { eventId, participantIds } = ratedEvent({ values: [4, 3, 5, 7] });
    let result: any = tournamentEngine.generateFlightProfile({ eventId, flightsCount: 2, scaleAttributes });
    expect(result.success).toEqual(true);
    expect(flightEntry(result, participantIds[0]).scaleValue).toEqual(4);
  });

  it('stores the number of a structured rating on the entry', () => {
    const values = [12.5, 20, 25, 30].map((wtnRating) => ({ wtnRating, confidence: 80 }));
    const { eventId, participantIds } = ratedEvent({ scaleName: WTN, values });
    setEntryScaleValues({ [participantIds[0]]: 1 });
    const wtnAttributes = { scaleType: RATING, eventType: SINGLES, scaleName: WTN };
    let result: any = tournamentEngine.generateFlightProfile({
      scaleAttributes: wtnAttributes,
      flightsCount: 2,
      eventId,
    });
    expect(result.success).toEqual(true);
    expect(flightEntry(result, participantIds[0]).scaleValue).toEqual(12.5);
    expect(flightEntry(result, participantIds[1]).scaleValue).toEqual(20);
  });

  it('refuses a scaled participant who has no event entry', () => {
    const { eventId, participantIds } = ratedEvent({ values: [1, 2, 3, 4] });
    const scaledEntries = [...participantIds, 'stale-participant'].map((participantId, index) => ({
      participantId,
      scaleValue: index + 1,
    }));
    let result: any = tournamentEngine.generateFlightProfile({
      flightsCount: 2,
      scaledEntries,
      scaleAttributes,
      eventId,
    });
    expect(result.error).toEqual(INVALID_PARTICIPANT_IDS);
  });
});

describe('flight entry order', () => {
  const scaleAttributes = { scaleType: RATING, eventType: SINGLES, scaleName: NTRP };

  it('places unrated entries after every rated entry, in input order', () => {
    const { eventId, participantIds } = ratedEvent({ values: [1, 2, 3, 4] });
    const [u1, r5, r0, u2] = participantIds;
    const scaleValues = { [u1]: undefined, [r5]: 5, [r0]: 0, [u2]: undefined };
    const cases = [
      { order: [u1, r5, r0, u2], expected: [r0, r5, u1, u2] },
      { order: [r5, u2, r0, u1], expected: [r0, r5, u2, u1] },
    ];
    for (const { order, expected } of cases) {
      const scaledEntries = order.map((participantId) => ({ participantId, scaleValue: scaleValues[participantId] }));
      let result: any = tournamentEngine.generateFlightProfile({
        flightsCount: 1,
        scaleAttributes,
        scaledEntries,
        eventId,
      });
      expect(result.success).toEqual(true);
      expect(result.flightProfile.flights[0].drawEntries.map(getParticipantId)).toEqual(expected);
    }
  });
});

describe('level flight sizes', () => {
  it('splits six entrants across four flights as 2, 2, 2 and 0', () => {
    const { eventId } = ratedEvent({ values: [1, 2, 3, 4, 5, 6] });
    let result: any = tournamentEngine.generateFlightProfile({ eventId, flightsCount: 4 });
    expect(result.success).toEqual(true);
    expect(result.flightProfile.flights.map((flight: any) => flight.drawEntries.length)).toEqual([2, 2, 2, 0]);
  });
});

describe('round robin generation', () => {
  it('refuses fewer than three players', () => {
    for (const drawSize of [1, 2]) {
      let result: any = generateRoundRobin({ drawSize });
      expect(result.error).toEqual(INVALID_DRAW_SIZE);
    }
  });

  it('lists every ordered pair of a three-player group', () => {
    let result: any = getRoundRobinGroupMatchUps({ drawPositions: [1, 2, 3] });
    expect(result.groupMatchUps).toHaveLength(6);
    expect(result.uniqueMatchUpGroupings).toEqual([
      [1, 2],
      [1, 3],
      [2, 3],
    ]);
  });
});

describe('voluntary consolation options', () => {
  it('leaves the caller options untouched when the draw type is refused', () => {
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8 }], setState: true });
    const participantIds = tournamentRecord.participants!.slice(0, 4).map(getParticipantId);
    let result: any = tournamentEngine.addEventEntries({ participantIds, entryStage: VOLUNTARY_CONSOLATION, drawId });
    expect(result.success).toEqual(true);
    const { drawDefinition, event } = tournamentEngine.getEvent({ drawId });

    const options: any = { drawDefinition, tournamentRecord, drawType: 'IMAGINARY_TYPE', event };
    const keys = Object.keys(options).sort();
    result = generateVoluntaryConsolation(options);
    expect(result.error).toBeDefined();
    expect(Object.keys(options).sort()).toEqual(keys);
  });
});

describe('voluntary consolation nested options', () => {
  it('leaves nested caller options untouched when a draw is generated', () => {
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 16 }], setState: true });
    const participantIds = tournamentRecord.participants!.slice(0, 8).map(getParticipantId);
    let result: any = tournamentEngine.addEventEntries({ participantIds, entryStage: VOLUNTARY_CONSOLATION, drawId });
    expect(result.success).toEqual(true);
    const { drawDefinition, event } = tournamentEngine.getEvent({ drawId });

    const options: any = {
      structureOptions: { groupSize: 4, playoffGroups: [{ finishingPositions: [1], structureName: 'Gold' }] },
      playoffAttributes: { '0': { name: 'Consolation' } },
      drawType: ROUND_ROBIN_WITH_PLAYOFF,
      tournamentRecord,
      drawDefinition,
      event,
    };
    const nested = JSON.stringify({
      structureOptions: options.structureOptions,
      playoffAttributes: options.playoffAttributes,
      drawDefinition: options.drawDefinition,
    });
    result = generateVoluntaryConsolation(options);
    expect(result.success).toEqual(true);
    expect(
      JSON.stringify({
        structureOptions: options.structureOptions,
        playoffAttributes: options.playoffAttributes,
        drawDefinition: options.drawDefinition,
      }),
    ).toEqual(nested);
  });
});

describe('custom lucky draw round profile', () => {
  it('refuses fractional matchUp counts', () => {
    let result: any = customLuckyDraw({ drawSize: 8, roundProfile: [4.5, 2, 1] });
    expect(result.error).toEqual(INVALID_VALUES);
    result = customLuckyDraw({ drawSize: 8, roundProfile: [4, 2.7, 1] });
    expect(result.error).toEqual(INVALID_VALUES);
    result = customLuckyDraw({ drawSize: 8, roundProfile: [4, 2, 1] });
    expect(result.error).toBeUndefined();
  });
});

describe('feed-in link-fed rounds', () => {
  it('treats an empty finishing-round list as omitted', () => {
    let result: any = feedInMatchUps({ drawSize: 12, linkFedRoundNumbers: [2], linkFedFinishingRoundNumbers: [] });
    const drawPositions = result.matchUps.flatMap((matchUp: any) => matchUp.drawPositions ?? []).filter(Boolean);
    expect(Math.min(...drawPositions)).toBeGreaterThanOrEqual(1);

    const omitted: any = feedInMatchUps({ drawSize: 12, linkFedRoundNumbers: [2] });
    expect(result.matchUps.map((matchUp: any) => matchUp.drawPositions)).toEqual(
      omitted.matchUps.map((matchUp: any) => matchUp.drawPositions),
    );
  });
});
