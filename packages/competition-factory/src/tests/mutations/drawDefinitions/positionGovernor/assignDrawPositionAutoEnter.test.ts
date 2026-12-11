import { generateAndAttachFlights } from '@Tests/helpers/generateAndAttachFlights';
import { getParticipantId } from '@Functions/global/extractors';
import { setSubscriptions } from '@Global/state/globalState';
import { tournamentEngine } from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants and types
import { DIRECT_ACCEPTANCE, ALTERNATE, WILDCARD } from '@Constants/entryStatusConstants';
import { MAIN, QUALIFYING } from '@Constants/drawDefinitionConstants';
import { INDIVIDUAL, PAIR } from '@Constants/participantConstants';
import { topicConstants } from '@Constants/topicConstants';
import { FEMALE, MALE } from '@Constants/genderConstants';
import { COMPETITOR } from '@Constants/participantRoles';
import {
  NO_STAGE_SPACE_AVAILABLE_FOR_ENTRY_STATUS,
  PARTICIPANT_ENTRY_NOT_FOUND,
  INVALID_PARTICIPANT_IDS,
  INVALID_DRAW_POSITION,
  EXISTING_FLIGHT,
} from '@Constants/errorConditionConstants';

/**
 * `assignDrawPosition({ autoEnter: true })` enters a tournament participant missing from the draw's event or the draw,
 * after the entry writers' own eligibility checks, and seats them, in one write. Without the option the placement is
 * refused with PARTICIPANT_ENTRY_NOT_FOUND, as in 8.0. Every refusal, of the entry or of the placement, writes nothing
 * and announces nothing.
 */

const ENTRY_TOPICS = [
  topicConstants.MODIFY_EVENT_ENTRIES,
  topicConstants.MODIFY_DRAW_ENTRIES,
  topicConstants.MODIFY_POSITION_ASSIGNMENTS,
  topicConstants.MODIFY_DRAW_DEFINITION,
  topicConstants.MODIFY_EVENT,
];

function listen() {
  const heard: { [topic: string]: any[] } = {};
  setSubscriptions({
    subscriptions: Object.fromEntries(
      ENTRY_TOPICS.map((topic) => [
        topic,
        (payload: any[]) => {
          heard[topic] = (heard[topic] ?? []).concat(payload);
        },
      ]),
    ),
  });
  return heard;
}

const snapshot = () => JSON.stringify(tournamentEngine.getTournament().tournamentRecord);

function seatOf({ drawId, stage = MAIN }: { drawId: string; stage?: string }) {
  const { drawDefinition } = eventOf(drawId);
  const structure: any = drawDefinition?.structures?.find((structure: any) => structure.stage === stage);
  const bye = structure.positionAssignments.find((assignment: any) => assignment.bye);
  return { structureId: structure.structureId, drawPosition: bye?.drawPosition, structure };
}

function unenteredParticipantIds() {
  const { events }: any = tournamentEngine.getEvents();
  const { participants }: any = tournamentEngine.getParticipants({
    participantFilters: { participantTypes: [INDIVIDUAL] },
  });
  const entered = new Set(
    events
      .flatMap((event: any) => [
        ...(event.entries ?? []),
        ...(event.drawDefinitions ?? []).flatMap((draw: any) => draw.entries ?? []),
      ])
      .map(getParticipantId),
  );
  return participants.map(getParticipantId).filter((participantId: string) => !entered.has(participantId));
}

function mainDraw(eventProfile: any = {}) {
  const {
    drawIds: [drawId],
    eventIds: [eventId],
  } = mocksEngine.generateTournamentRecord({
    eventProfiles: [{ drawProfiles: [{ drawSize: 32, participantsCount: 30 }], ...eventProfile }],
    participantsProfile: { participantsCount: 40 },
    setState: true,
  });
  return { drawId, eventId };
}

// the event and the draw as stored, read as the tests read them
const eventOf = (drawId: string): any => tournamentEngine.getEvent({ drawId });

const entryOf = (entries: any[] | undefined, participantId: string) =>
  entries?.find((entry: any) => entry.participantId === participantId);

describe('without autoEnter', () => {
  it('refuses an unentered participant as 8.0 does, writing nothing', () => {
    const { drawId } = mainDraw();
    const { structureId, drawPosition } = seatOf({ drawId });
    const [participantId] = unenteredParticipantIds();
    const before = snapshot();
    const heard = listen();

    let result: any = tournamentEngine.assignDrawPosition({ drawId, structureId, drawPosition, participantId });
    expect(result.error).toEqual(PARTICIPANT_ENTRY_NOT_FOUND);

    result = tournamentEngine.assignDrawPosition({
      autoEnter: false,
      participantId,
      drawPosition,
      structureId,
      drawId,
    });
    expect(result.error).toEqual(PARTICIPANT_ENTRY_NOT_FOUND);
    expect(snapshot()).toEqual(before);
    expect(heard).toEqual({});
  });
});

describe('with autoEnter, an eligible participant', () => {
  it('is entered in the event and the draw and seated in one call, with the entry writers notices', () => {
    const { drawId, eventId } = mainDraw();
    const { structureId, drawPosition } = seatOf({ drawId });
    const [participantId] = unenteredParticipantIds();
    const heard = listen();

    let result: any = tournamentEngine.assignDrawPosition({
      autoEnter: true,
      participantId,
      drawPosition,
      structureId,
      drawId,
    });
    expect(result.success).toEqual(true);

    const { event, drawDefinition } = eventOf(drawId);
    expect(entryOf(event.entries, participantId)).toMatchObject({ entryStatus: DIRECT_ACCEPTANCE, entryStage: MAIN });
    expect(entryOf(drawDefinition.entries, participantId)).toMatchObject({
      entryStatus: DIRECT_ACCEPTANCE,
      entryStage: MAIN,
    });
    const seated = seatOf({ drawId }).structure.positionAssignments.find(
      (assignment: any) => assignment.drawPosition === drawPosition,
    );
    expect(seated.participantId).toEqual(participantId);
    expect(seated.bye).toBeFalsy();

    // the same notices addEventEntries and addDrawEntries send, then the placement's
    expect(heard[topicConstants.MODIFY_EVENT_ENTRIES]?.map((payload) => payload.eventId)).toEqual([eventId]);
    expect(heard[topicConstants.MODIFY_DRAW_ENTRIES]?.map((payload) => payload.drawId)).toEqual([drawId]);
    expect(heard[topicConstants.MODIFY_POSITION_ASSIGNMENTS]?.length).toBeGreaterThan(0);

    // a re-assertion enters nothing again
    result = tournamentEngine.assignDrawPosition({ autoEnter: true, participantId, drawPosition, structureId, drawId });
    expect(result.success).toEqual(true);
    const after = eventOf(drawId);
    expect(after.event.entries.filter((entry: any) => entry.participantId === participantId).length).toEqual(1);
    expect(after.drawDefinition.entries.filter((entry: any) => entry.participantId === participantId).length).toEqual(
      1,
    );
  });

  it('is entered and seated through executionQueue', () => {
    const { drawId } = mainDraw();
    const { structureId, drawPosition } = seatOf({ drawId });
    const [participantId] = unenteredParticipantIds();

    const result: any = tournamentEngine.executionQueue([
      {
        method: 'assignDrawPosition',
        params: { autoEnter: true, participantId, drawPosition, structureId, drawId },
      },
    ]);
    expect(result.success).toEqual(true);

    const { event, drawDefinition } = eventOf(drawId);
    expect(entryOf(event.entries, participantId)).toBeDefined();
    expect(entryOf(drawDefinition.entries, participantId)).toBeDefined();
    expect(unenteredParticipantIds()).not.toContain(participantId);
  });

  it('entered in the event only is entered in the draw, keeping a direct-entry status', () => {
    const { drawId, eventId } = mainDraw();
    const { structureId, drawPosition } = seatOf({ drawId });
    const [wildcardId, alternateId] = unenteredParticipantIds();
    let result: any = tournamentEngine.addEventEntries({
      eventId,
      participantIds: [wildcardId],
      entryStatus: WILDCARD,
    });
    expect(result.success).toEqual(true);
    result = tournamentEngine.addEventEntries({ eventId, participantIds: [alternateId], entryStatus: ALTERNATE });
    expect(result.success).toEqual(true);
    const eventEntriesBefore = eventOf(drawId).event.entries;

    result = tournamentEngine.assignDrawPosition({
      participantId: wildcardId,
      autoEnter: true,
      drawPosition,
      structureId,
      drawId,
    });
    expect(result.success).toEqual(true);
    let { event, drawDefinition } = eventOf(drawId);
    expect(event.entries).toEqual(eventEntriesBefore);
    expect(entryOf(drawDefinition.entries, wildcardId)).toMatchObject({ entryStatus: WILDCARD, entryStage: MAIN });

    // an ALTERNATE takes a seat in the field: its draw entry is a direct acceptance (its event entry is untouched)
    const { drawPosition: otherBye } = seatOf({ drawId });
    result = tournamentEngine.assignDrawPosition({
      participantId: alternateId,
      drawPosition: otherBye,
      autoEnter: true,
      structureId,
      drawId,
    });
    expect(result.success).toEqual(true);
    ({ event, drawDefinition } = eventOf(drawId));
    expect(entryOf(event.entries, alternateId).entryStatus).toEqual(ALTERNATE);
    expect(entryOf(drawDefinition.entries, alternateId).entryStatus).toEqual(DIRECT_ACCEPTANCE);
  });

  it('placed in a QUALIFYING structure is entered in the QUALIFYING stage', () => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [
        {
          qualifyingProfiles: [
            { structureProfiles: [{ drawSize: 16, qualifyingPositions: 4, participantsCount: 14 }] },
          ],
          drawSize: 32,
        },
      ],
      participantsProfile: { participantsCount: 60 },
      setState: true,
    });
    const { structureId, drawPosition } = seatOf({ drawId, stage: QUALIFYING });
    expect(drawPosition).toBeDefined();
    const [participantId] = unenteredParticipantIds();

    const result: any = tournamentEngine.assignDrawPosition({
      autoEnter: true,
      participantId,
      drawPosition,
      structureId,
      drawId,
    });
    expect(result.success).toEqual(true);

    const { event, drawDefinition } = eventOf(drawId);
    expect(entryOf(event.entries, participantId)).toMatchObject({
      entryStatus: DIRECT_ACCEPTANCE,
      entryStage: QUALIFYING,
    });
    expect(entryOf(drawDefinition.entries, participantId)).toMatchObject({
      entryStatus: DIRECT_ACCEPTANCE,
      entryStage: QUALIFYING,
    });
    const seated = seatOf({ drawId, stage: QUALIFYING }).structure.positionAssignments.find(
      (assignment: any) => assignment.drawPosition === drawPosition,
    );
    expect(seated.participantId).toEqual(participantId);
  });
});

// an event of 14 entries in two flights of 7, each drawn in 8 (one BYE each); the tournament has 6 more participants
function flightedEvent() {
  const {
    eventIds: [eventId],
  } = mocksEngine.generateTournamentRecord({
    eventProfiles: [{ participantsProfile: { participantsCount: 14 } }],
    participantsProfile: { participantsCount: 20 },
    setState: true,
  });
  const result: any = generateAndAttachFlights({ eventId, flightsCount: 2 });
  expect(result.success).toEqual(true);
  const [firstDrawId, secondDrawId] = result.flightProfile.flights.map((flight: any) => {
    const { drawDefinition } = tournamentEngine.generateDrawDefinition({
      drawEntries: flight.drawEntries,
      drawName: flight.drawName,
      drawId: flight.drawId,
      drawSize: 8,
      eventId,
    });
    const added: any = tournamentEngine.addDrawDefinition({ eventId, drawDefinition, flight });
    expect(added.success).toEqual(true);
    return flight.drawId;
  });
  return { eventId, firstDrawId, secondDrawId };
}

const flightOf = (eventId: string, drawId: string): any =>
  tournamentEngine.getFlightProfile({ eventId }).flightProfile?.flights.find((flight: any) => flight.drawId === drawId);

describe('with autoEnter, a flight draw', () => {
  it("enters the participant in the flight's drawEntries as well", () => {
    const { eventId, firstDrawId: drawId } = flightedEvent();
    const { structureId, drawPosition } = seatOf({ drawId });
    const [participantId] = unenteredParticipantIds();
    const heard = listen();

    const result: any = tournamentEngine.assignDrawPosition({
      autoEnter: true,
      participantId,
      drawPosition,
      structureId,
      drawId,
    });
    expect(result.success).toEqual(true);

    expect(entryOf(flightOf(eventId, drawId).drawEntries, participantId)).toMatchObject({
      entryStatus: DIRECT_ACCEPTANCE,
      entryStage: MAIN,
    });
    expect(entryOf(eventOf(drawId).drawDefinition.entries, participantId)).toBeDefined();
    // a flight's drawEntries live in the event's flight profile: addDrawEntries announces the event
    expect(heard[topicConstants.MODIFY_EVENT]?.length).toBeGreaterThan(0);
  });

  it('refuses a participant of another flight with EXISTING_FLIGHT, writing nothing', () => {
    const { eventId, firstDrawId: drawId, secondDrawId } = flightedEvent();
    const { structureId, drawPosition } = seatOf({ drawId });
    const participantId = flightOf(eventId, secondDrawId).drawEntries[0].participantId;
    const before = snapshot();
    const heard = listen();

    const result: any = tournamentEngine.assignDrawPosition({
      autoEnter: true,
      participantId,
      drawPosition,
      structureId,
      drawId,
    });
    expect(result.error).toEqual(EXISTING_FLIGHT);
    expect(result.context.participantIds).toEqual([participantId]);
    expect(snapshot()).toEqual(before);
    expect(heard).toEqual({});
  });
});

describe('with autoEnter, an ineligible participant is refused as the entry writers refuse them, writing nothing', () => {
  function expectRefused({ drawId, participantId, error }: { drawId: string; participantId: string; error: any }) {
    const { structureId, drawPosition } = seatOf({ drawId });
    const before = snapshot();
    const heard = listen();

    const result: any = tournamentEngine.assignDrawPosition({
      autoEnter: true,
      participantId,
      drawPosition,
      structureId,
      drawId,
    });
    expect(result.error).toEqual(error);
    expect(snapshot()).toEqual(before);
    expect(heard).toEqual({});
    return result;
  }

  function addIndividual(person: any) {
    const participant: any = { participantType: INDIVIDUAL, participantRole: COMPETITOR, person };
    const result: any = tournamentEngine.addParticipant({ participant, returnParticipant: true });
    expect(result.success).toEqual(true);
    return result.participant.participantId;
  }

  it('of the wrong gender', () => {
    const { drawId } = mainDraw({ gender: MALE });
    const participantId = addIndividual({ standardFamilyName: 'Family', standardGivenName: 'Given', sex: FEMALE });
    const result = expectRefused({ drawId, participantId, error: INVALID_PARTICIPANT_IDS });
    expect(result.context.mismatchedGender).toEqual([{ participantId, sex: FEMALE }]);
  });

  it("outside the event's category", () => {
    const { drawId } = mainDraw({ category: { ageCategoryCode: 'U12' } });
    const participantId = addIndividual({
      standardFamilyName: 'Family',
      standardGivenName: 'Given',
      birthDate: '1980-01-01',
    });
    const result = expectRefused({ drawId, participantId, error: INVALID_PARTICIPANT_IDS });
    expect(result.context.categoryRejections?.[0]?.participantId).toEqual(participantId);
  });

  it('of the wrong participant type', () => {
    const { drawId } = mainDraw();
    const individualParticipantIds = unenteredParticipantIds().slice(0, 2);
    const participant: any = { participantType: PAIR, participantRole: COMPETITOR, individualParticipantIds };
    const added: any = tournamentEngine.addParticipant({ participant, returnParticipant: true });
    expect(added.success).toEqual(true);
    expectRefused({ drawId, participantId: added.participant.participantId, error: INVALID_PARTICIPANT_IDS });
  });

  it('where the stage has no space left for another entry', () => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 8, participantsCount: 8 }],
      participantsProfile: { participantsCount: 12 },
      setState: true,
    });
    const { structureId } = seatOf({ drawId });
    const result: any = tournamentEngine.removeDrawPositionAssignment({ drawId, structureId, drawPosition: 1 });
    expect(result.success).toEqual(true);
    const [participantId] = unenteredParticipantIds();

    const before = snapshot();
    const refused: any = tournamentEngine.assignDrawPosition({
      autoEnter: true,
      drawPosition: 1,
      participantId,
      structureId,
      drawId,
    });
    expect(refused.error).toEqual(NO_STAGE_SPACE_AVAILABLE_FOR_ENTRY_STATUS);
    expect(snapshot()).toEqual(before);
  });
});

it('with autoEnter, a placement refused once the participant is entered writes no entry', () => {
  const { drawId } = mainDraw();
  const { structureId } = seatOf({ drawId });
  const [participantId] = unenteredParticipantIds();
  const before = snapshot();
  const heard = listen();

  const result: any = tournamentEngine.assignDrawPosition({
    drawPosition: 33,
    autoEnter: true,
    participantId,
    structureId,
    drawId,
  });
  expect(result.error).toEqual(INVALID_DRAW_POSITION);
  expect(snapshot()).toEqual(before);
  expect(heard).toEqual({});
  expect(unenteredParticipantIds()).toContain(participantId);
});
