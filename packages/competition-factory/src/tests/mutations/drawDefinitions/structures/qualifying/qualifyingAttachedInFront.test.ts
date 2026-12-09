import { getParticipantId } from '@Functions/global/extractors';
import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';
import {
  addParallelDraw,
  completeStructure,
  drawOf,
  mainStructure,
  positionedIn,
  profile,
  qualifyingStructures,
  seatsOf,
  structureOf,
  winnersOf,
} from './parallelQualifyingHarness';

// constants and fixtures
import POLICY_POSITION_ACTIONS_UNRESTRICTED from '@Fixtures/policies/POLICY_POSITION_ACTIONS_UNRESTRICTED';
import { ASSIGN_PARTICIPANT } from '@Constants/positionActionConstants';
import { QUALIFYING } from '@Constants/drawDefinitionConstants';

const sequenceOf = (entries: any[], participantIds: string[]) =>
  participantIds.map(
    (participantId) => entries.find((entry) => entry.participantId === participantId)?.entryStageSequence ?? 1,
  );

const seatOf = (drawId: string, structureId: string, participantId: string): number =>
  seatsOf(drawId, structureId).find((seat: any) => seat.participantId === participantId).drawPosition;

const vacate = (drawId: string, structureId: string, participantId: string) => {
  const drawPosition = seatOf(drawId, structureId, participantId);
  const result: any = tournamentEngine.removeDrawPositionAssignment({ drawId, structureId, drawPosition });
  expect(result.success).toEqual(true);
  return drawPosition;
};

const offeredAt = (drawId: string, structureId: string, drawPosition: number): string[] =>
  (
    tournamentEngine
      .positionActions({ policyDefinitions: POLICY_POSITION_ACTIONS_UNRESTRICTED, structureId, drawPosition, drawId })
      .validActions.find((action: any) => action.type === ASSIGN_PARTICIPANT)?.availableParticipantIds ?? []
  ).toSorted();

/**
 * MAIN of 32 with 28 entries and a Qualifying of 8 sending 4, positioned; two of its participants are then taken out
 * of their positions, and a pre-qualifying structure of 4 sending 2 is attached in front of it.
 */
function attachedInFront() {
  mocksEngine.generateTournamentRecord({ participantsProfile: { participantsCount: 38 }, setState: true });
  const participantIds: string[] = tournamentEngine.getParticipants().participants.map(getParticipantId);
  const eventId: string = tournamentEngine.addEvent({ event: { eventName: 'In front' } }).event.eventId;
  tournamentEngine.addEventEntries({ eventId, participantIds: participantIds.slice(0, 28) });
  const qualifyingIds = participantIds.slice(28, 36);
  tournamentEngine.addEventEntries({ eventId, participantIds: qualifyingIds, entryStage: QUALIFYING });
  const spareIds = participantIds.slice(36);
  const { drawId } = addParallelDraw(eventId, { qualifyingProfiles: [profile(8, 4)] });
  const qualifying: string = qualifyingStructures(drawId)[0].structureId;
  const main: string = mainStructure(drawId).structureId;

  const unplaced = positionedIn(drawId, qualifying).slice(0, 2);
  for (const participantId of unplaced) vacate(drawId, qualifying, participantId);
  const members = positionedIn(drawId, qualifying);
  expect(members.length).toEqual(6);

  const result: any = tournamentEngine.addQualifyingStructure({
    targetStructureId: qualifying,
    qualifyingPositions: 2,
    drawSize: 4,
    drawId,
  });
  expect(result.success).toEqual(true);
  const pre: string = qualifyingStructures(drawId).find(
    (structure: any) => structure.structureId !== qualifying,
  ).structureId;
  return { eventId, drawId, main, qualifying, pre, members, unplaced, spareIds };
}

/** Enters the spare participants in the first qualifying stage and positions the pre-qualifying structure. */
function fillPreQualifying({ eventId, drawId, pre, spareIds }: ReturnType<typeof attachedInFront>) {
  const entry = { participantIds: spareIds, entryStage: QUALIFYING, entryStageSequence: 1 };
  let result: any = tournamentEngine.addEventEntries({ eventId, ...entry });
  expect(result.success).toEqual(true);
  result = tournamentEngine.addDrawEntries({ drawId, ...entry });
  expect(result.success).toEqual(true);
  result = tournamentEngine.automatedPositioning({ drawId, structureId: pre });
  expect(result.success).toEqual(true);
}

describe('a pre-qualifying structure attached in front of a positioned qualifying structure', () => {
  it("makes it sequence 2 and takes its members' entries with it: the unplaced entries are the new first stage's", () => {
    const scenario = attachedInFront();
    const { eventId, drawId, qualifying, pre, members, unplaced } = scenario;
    expect(structureOf(drawId, qualifying).stageSequence).toEqual(2);
    expect(structureOf(drawId, pre).stageSequence).toEqual(1);

    // the draw's entries, and its flight's, follow the structure their participants are positioned in
    const drawEntries = drawOf(drawId).entries;
    expect(sequenceOf(drawEntries, members)).toEqual(members.map(() => 2));
    expect(sequenceOf(drawEntries, unplaced)).toEqual([1, 1]);
    const flight = tournamentEngine
      .getFlightProfile({ eventId })
      .flightProfile.flights.find((candidate: any) => candidate.drawId === drawId);
    expect(sequenceOf(flight.drawEntries, members)).toEqual(members.map(() => 2));
    expect(sequenceOf(flight.drawEntries, unplaced)).toEqual([1, 1]);
    // the event's entries are every draw's: they are as they were
    const eventEntries = tournamentEngine.getEvent({ eventId }).event.entries;
    expect(sequenceOf(eventEntries, members)).toEqual(members.map(() => 1));

    // a member taken out of its position is offered back to its structure, and nobody else is
    const drawPosition = vacate(drawId, qualifying, members[0]);
    expect(offeredAt(drawId, qualifying, drawPosition)).toEqual([members[0]]);
    const result: any = tournamentEngine.assignDrawPosition({
      participantId: members[0],
      structureId: qualifying,
      drawPosition,
      drawId,
    });
    expect(result.success).toEqual(true);

    // the pre-qualifying structure's pool is the unplaced first stage entries: none of the members
    fillPreQualifying(scenario);
    expect(positionedIn(drawId, pre).toSorted()).toEqual([...unplaced, ...scenario.spareIds].sort());
    expect(positionedIn(drawId, qualifying).toSorted()).toEqual(members.toSorted());
  });

  it('plays through: its qualifiers join the members, whose qualifiers fill MAIN', () => {
    const scenario = attachedInFront();
    const { eventId, drawId, main, qualifying, pre, members } = scenario;
    fillPreQualifying(scenario);
    // the positions the members left open are the pre-qualifiers'
    let result: any = tournamentEngine.automatedPositioning({ drawId, structureId: qualifying });
    expect(result.success).toEqual(true);
    expect(seatsOf(drawId, qualifying).filter((seat: any) => seat.qualifier && !seat.participantId).length).toEqual(2);
    expect(positionedIn(drawId, qualifying).toSorted()).toEqual(members.toSorted());

    completeStructure(drawId, pre);
    const preQualifiers = winnersOf(drawId, pre, 1);
    result = tournamentEngine.qualifierProgression({
      structureId: qualifying,
      targetRoundNumber: 1,
      eventId,
      drawId,
    });
    expect(result.success).toEqual(true);
    expect(positionedIn(drawId, qualifying).toSorted()).toEqual([...members, ...preQualifiers].sort());

    completeStructure(drawId, qualifying);
    result = tournamentEngine.qualifierProgression({ drawId, eventId, targetRoundNumber: 1 });
    expect(result.success).toEqual(true);
    expect(result.assignedParticipants.length).toEqual(4);
    expect(new Set(positionedIn(drawId, main)).size).toEqual(32);
  });

  it('removed again, leaves the qualifying structure sequence 2 with its members in its pool', () => {
    const scenario = attachedInFront();
    const { eventId, drawId, main, qualifying, pre, members, unplaced } = scenario;
    fillPreQualifying(scenario);

    let result: any = tournamentEngine.removeStructure({ drawId, structureId: pre });
    expect(result.success).toEqual(true);
    expect(qualifyingStructures(drawId).map((structure: any) => structure.structureId)).toEqual([qualifying]);
    expect(structureOf(drawId, qualifying).stageSequence).toEqual(2);
    expect(positionedIn(drawId, qualifying).toSorted()).toEqual(members.toSorted());
    expect(sequenceOf(drawOf(drawId).entries, members)).toEqual(members.map(() => 2));

    // its members are still its candidates; the first stage entries are not
    const drawPosition = vacate(drawId, qualifying, members[0]);
    expect(offeredAt(drawId, qualifying, drawPosition)).toEqual([members[0]]);
    result = tournamentEngine.assignDrawPosition({
      participantId: members[0],
      structureId: qualifying,
      drawPosition,
      drawId,
    });
    expect(result.success).toEqual(true);

    // an entry moved to the second stage is the structure's to position; it plays through to MAIN
    result = tournamentEngine.setEntryQualifyingPath({ drawId, participantIds: unplaced, entryStageSequence: 2 });
    expect(result.success).toEqual(true);
    result = tournamentEngine.automatedPositioning({ drawId, structureId: qualifying, participantIds: unplaced });
    expect(result.success).toEqual(true);
    expect(positionedIn(drawId, qualifying).toSorted()).toEqual([...members, ...unplaced].sort());
    completeStructure(drawId, qualifying);
    result = tournamentEngine.qualifierProgression({ drawId, eventId, targetRoundNumber: 1 });
    expect(result.success).toEqual(true);
    expect(result.assignedParticipants.length).toEqual(4);
    expect(new Set(positionedIn(drawId, main)).size).toEqual(32);
  });
});
