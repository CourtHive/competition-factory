import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import scaleEngine from '@Engines/scaleEngine';
import { expect, it } from 'vitest';

// constants
import { POLICY_TYPE_RANKING_POINTS } from '@Constants/policyConstants';

const seededDrawValues = (participants: any[], drawId: string) =>
  participants
    .map((participant) => participant.draws?.find((draw) => draw.drawId === drawId)?.seedValue)
    .filter(Boolean);

it('shows published seeding in draw entries read with usePublishState', () => {
  const {
    drawIds: [drawId],
    eventIds: [eventId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, seedsCount: 2 }],
    setState: true,
  });

  const params = { withSeeding: true, withDraws: true, withEvents: true };
  let result: any = tournamentEngine.getParticipants(params);
  expect(seededDrawValues(result.participants, drawId).length).toEqual(2);

  result = tournamentEngine.publishEvent({ eventId });
  expect(result.success).toEqual(true);

  // the event is published, its seeding is not
  result = tournamentEngine.getParticipants({ ...params, usePublishState: true });
  expect(seededDrawValues(result.participants, drawId)).toEqual([]);

  result = tournamentEngine.publishEventSeeding({ eventId });
  expect(result.success).toEqual(true);

  result = tournamentEngine.getParticipants({ ...params, usePublishState: true });
  expect(seededDrawValues(result.participants, drawId).length).toEqual(2);

  result = tournamentEngine.unPublishEventSeeding({ eventId });
  expect(result.success).toEqual(true);

  result = tournamentEngine.getParticipants({ ...params, usePublishState: true });
  expect(seededDrawValues(result.participants, drawId)).toEqual([]);
});

const awardProfiles = [
  {
    profileName: '2025',
    dateRanges: [{ startDate: '2024-12-31', endDate: '2025-12-31' }],
    finishingPositionRanges: { 1: 100 },
  },
  {
    profileName: '2026',
    dateRanges: [{ startDate: '2025-12-31', endDate: '2026-12-31' }],
    finishingPositionRanges: { 1: 200 },
  },
];

function generateDatedRecord() {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    policyDefinitions: { [POLICY_TYPE_RANKING_POINTS]: { awardProfiles } },
    tournamentAttributes: { startDate: '2025-12-28', endDate: '2026-01-04' },
    drawProfiles: [{ drawSize: 4 }],
    completeAllMatchUps: true,
  });
  return tournamentRecord;
}

const awardedPoints = () => {
  const result: any = scaleEngine.getTournamentPoints();
  expect(result.success).toEqual(true);
  return (Object.values(result.personPoints).flat() as any[]).map(({ points }) => points);
};

it('dates ranking awards by the event when the event is shorter than the tournament', () => {
  const tournamentRecord = generateDatedRecord();

  // the tournament spans both ranges and fits neither; the event fits 2026
  const event = tournamentRecord.events?.[0];
  Object.assign(event ?? {}, { startDate: '2026-01-02', endDate: '2026-01-04' });
  tournamentEngine.setState(tournamentRecord);

  const { derivedEventInfo } = tournamentEngine.getParticipants({ withEvents: true });
  expect(derivedEventInfo[event?.eventId ?? '']).toMatchObject({ startDate: '2026-01-02', endDate: '2026-01-04' });
  expect(awardedPoints()).toEqual([200]);
});

it('dates ranking awards by the draw before the event', () => {
  const tournamentRecord = generateDatedRecord();

  const event = tournamentRecord.events?.[0];
  Object.assign(event ?? {}, { startDate: '2026-01-02', endDate: '2026-01-04' });
  const drawDefinition = event?.drawDefinitions?.[0];
  Object.assign(drawDefinition ?? {}, { startDate: '2025-12-29', endDate: '2025-12-31' });
  tournamentEngine.setState(tournamentRecord);

  expect(awardedPoints()).toEqual([100]);
});
