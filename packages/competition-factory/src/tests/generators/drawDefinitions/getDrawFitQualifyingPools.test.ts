import { getParticipantId } from '@Functions/global/extractors';
import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { FEED_IN, MAIN, QUALIFYING } from '@Constants/drawDefinitionConstants';

// A qualifying structure's pool is the QUALIFYING entries of its stageSequence that lead to the MAIN round it feeds.
// The entries left out of one pool say nothing about another: a structure into round 3 whose 16 entries fill its 16
// positions fits, however many entries the round 1 pool could not place.

const structureProfile = (drawSize: number, qualifyingPositions: number) => ({ drawSize, qualifyingPositions });

/** 24 MAIN entries, then `intoRound3` and `intoRound1` QUALIFYING entries, each with its path set. */
function staggeredEvent({ intoRound3, intoRound1 }: { intoRound3: number; intoRound1: number }) {
  mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount: 24 + intoRound3 + intoRound1 },
    setState: true,
  });
  const participantIds: string[] = tournamentEngine.getParticipants().participants.map(getParticipantId);
  const { event } = tournamentEngine.addEvent({ event: { eventName: 'Staggered qualifying' } });
  const eventId: string = event.eventId;
  const qualifyingIds = participantIds.slice(24);
  const round3Ids = qualifyingIds.slice(0, intoRound3);
  const round1Ids = qualifyingIds.slice(intoRound3);
  expect(tournamentEngine.addEventEntries({ eventId, participantIds: participantIds.slice(0, 24) }).success).toBe(true);
  expect(
    tournamentEngine.addEventEntries({ eventId, participantIds: qualifyingIds, entryStage: QUALIFYING }).success,
  ).toBe(true);
  expect(tournamentEngine.setEntryQualifyingPath({ eventId, participantIds: round3Ids, roundTarget: 3 }).success).toBe(
    true,
  );
  expect(tournamentEngine.setEntryQualifyingPath({ eventId, participantIds: round1Ids, roundTarget: 1 }).success).toBe(
    true,
  );
  return { eventId, round1Ids, round3Ids };
}

const fitOf = (eventId: string, qualifyingProfiles: unknown[]) =>
  tournamentEngine.getDrawFit({
    structureOptions: { feedRoundsProfile: [8, 8] },
    drawType: FEED_IN,
    qualifyingProfiles,
    drawSize: 48,
    eventId,
  });

const summary = (fit: any) =>
  fit.structures.map(({ stage, positions, placed, notPlaced, status }: any) => [
    stage,
    positions,
    placed,
    notPlaced,
    status,
  ]);

it('a structure into round 3 is not over capacity because the round 1 pool overflows', () => {
  const { eventId, round1Ids } = staggeredEvent({ intoRound3: 16, intoRound1: 36 });
  const fit: any = fitOf(eventId, [
    { roundTarget: 3, structureProfiles: [structureProfile(16, 8)] },
    { roundTarget: 1, structureProfiles: [structureProfile(32, 8)] },
  ]);
  expect(fit.success).toEqual(true);
  // the four left out all lead to round 1
  expect(fit.notPlaced.length).toEqual(4);
  expect(fit.notPlaced.every(({ participantId }: any) => round1Ids.includes(participantId))).toEqual(true);
  expect(summary(fit)).toEqual([
    [QUALIFYING, 32, 32, 4, 'OVER'],
    [QUALIFYING, 16, 16, 0, 'FITS'],
    [MAIN, 48, 24, 0, 'SHORT'],
  ]);
});

it('parallel structures into round 1 both report their shared pool; the structure into round 3 its own', () => {
  const { eventId, round1Ids } = staggeredEvent({ intoRound3: 16, intoRound1: 28 });
  const fit: any = fitOf(eventId, [
    { roundTarget: 3, structureProfiles: [structureProfile(16, 8)] },
    { roundTarget: 1, structureProfiles: [structureProfile(16, 4)] },
    { roundTarget: 1, structureProfiles: [structureProfile(8, 4)] },
  ]);
  expect(fit.success).toEqual(true);
  expect(fit.notPlaced.length).toEqual(4);
  expect(fit.notPlaced.every(({ participantId }: any) => round1Ids.includes(participantId))).toEqual(true);
  expect(summary(fit)).toEqual([
    [QUALIFYING, 16, 16, 4, 'OVER'],
    [QUALIFYING, 8, 8, 4, 'OVER'],
    [QUALIFYING, 16, 16, 0, 'FITS'],
    [MAIN, 48, 24, 0, 'SHORT'],
  ]);
});

it('entries with no path are every pool of their stage: each first-sequence structure reports them', () => {
  mocksEngine.generateTournamentRecord({ participantsProfile: { participantsCount: 24 + 28 }, setState: true });
  const participantIds: string[] = tournamentEngine.getParticipants().participants.map(getParticipantId);
  const { event } = tournamentEngine.addEvent({ event: { eventName: 'Parallel qualifying' } });
  tournamentEngine.addEventEntries({ eventId: event.eventId, participantIds: participantIds.slice(0, 24) });
  tournamentEngine.addEventEntries({
    participantIds: participantIds.slice(24),
    entryStage: QUALIFYING,
    eventId: event.eventId,
  });
  const fit: any = tournamentEngine.getDrawFit({
    qualifyingProfiles: [
      { structureProfiles: [structureProfile(16, 4)] },
      { structureProfiles: [structureProfile(8, 4)] },
    ],
    eventId: event.eventId,
    drawSize: 32,
  });
  expect(fit.success).toEqual(true);
  expect(summary(fit)).toEqual([
    [QUALIFYING, 16, 16, 4, 'OVER'],
    [QUALIFYING, 8, 8, 4, 'OVER'],
    [MAIN, 32, 24, 0, 'FITS'],
  ]);
});
