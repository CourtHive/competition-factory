import { generateAndAttachFlights } from '@Tests/helpers/generateAndAttachFlights';
import { resolveFromParameters } from '@Acquire/resolveFromParameters';
import { findDrawDefinition } from '@Acquire/findDrawDefinition';
import { publicFindDrawMatchUp } from '@Acquire/findDrawMatchUp';
import { findTournamentId } from '@Acquire/findTournamentId';
import { publicFindMatchUp } from '@Acquire/findMatchUp';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { findEvent } from '@Acquire/findEvent';
import { describe, expect, it } from 'vitest';

// constants
import { STRUCTURE } from '@Constants/attributeConstants';
import {
  DRAW_DEFINITION_NOT_FOUND,
  INVALID_VALUES,
  MATCHUP_NOT_FOUND,
  MISSING_VALUE,
  STRUCTURE_NOT_FOUND,
} from '@Constants/errorConditionConstants';

// two tournaments whose events share one eventId; only the first holds a draw
function sharedEventId() {
  const first: any = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 4, participantsCount: 3 }],
  }).tournamentRecord;
  const second: any = mocksEngine.generateTournamentRecord({
    eventProfiles: [{ eventName: 'Second' }],
  }).tournamentRecord;
  const eventId = first.events[0].eventId;
  second.events[0].eventId = eventId;
  const drawDefinition = first.events[0].drawDefinitions[0];
  return {
    first,
    second,
    eventId,
    drawId: drawDefinition.drawId,
    structureId: drawDefinition.structures[0].structureId,
  };
}

// two tournaments whose draws share one drawId
function sharedDrawId() {
  const first: any = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }] }).tournamentRecord;
  const second: any = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 4, drawName: 'Second' }],
  }).tournamentRecord;
  const drawId = first.events[0].drawDefinitions[0].drawId;
  second.events[0].drawDefinitions[0].drawId = drawId;
  return { first, second, drawId };
}

describe('an id held by more than one loaded tournament', () => {
  it('returns the draw, its event and its tournamentId from the one tournament that holds the draw', () => {
    const { first, second, drawId } = sharedEventId();
    const tournamentRecords = { [first.tournamentId]: first, [second.tournamentId]: second };
    const result: any = findEvent({ tournamentRecords, drawId });
    expect(result.event).toBe(first.events[0]);
    expect(result.drawDefinition).toBe(first.events[0].drawDefinitions[0]);
    expect(result.tournamentId).toEqual(first.tournamentId);
  });

  it('writes to the record that holds the draw when the event id is shared', () => {
    const { first, second, drawId, structureId } = sharedEventId();
    tournamentEngine.setState([first, second]);
    const { positionAssignments } = tournamentEngine.getPositionAssignments({ drawId, structureId });
    const bye = positionAssignments.find(({ bye }: any) => bye);
    const placed = positionAssignments.map(({ participantId }: any) => participantId);
    const unplaced = first.participants.find(({ participantId }: any) => !placed.includes(participantId));

    let result: any = tournamentEngine.removeDrawPositionAssignment({
      drawPosition: bye.drawPosition,
      structureId,
      drawId,
    });
    expect(result.success).toEqual(true);

    // the participant is in the draw's own tournament; resolved against the other record it is not found
    result = tournamentEngine.assignDrawPosition({
      participantId: unplaced.participantId,
      drawPosition: bye.drawPosition,
      structureId,
      drawId,
    });
    expect(result.error).toBeUndefined();
    expect(result.success).toEqual(true);
  });

  it('refuses an eventId held by two tournaments unless the tournament is named', () => {
    const { first, second, eventId } = sharedEventId();
    tournamentEngine.setState([first, second]);

    let result: any = tournamentEngine.getEvent({ eventId });
    expect(result.error).toEqual(INVALID_VALUES);
    expect(result.event).toBeUndefined();

    result = tournamentEngine.getEvent({ eventId, tournamentId: second.tournamentId });
    expect(result.error).toBeUndefined();
    expect(result.event.eventName).toEqual('Second');

    result = tournamentEngine.getEvent({ eventId, tournamentId: first.tournamentId });
    expect(result.event.eventName).toEqual(first.events[0].eventName);
    expect(result.event.eventName).not.toEqual('Second');
  });

  it('refuses a drawId held by two tournaments unless the tournament is named', () => {
    const { first, second, drawId } = sharedDrawId();
    tournamentEngine.setState([first, second]);

    let result: any = tournamentEngine.getEvent({ drawId });
    expect(result.error).toEqual(INVALID_VALUES);

    result = tournamentEngine.getEvent({ drawId, tournamentId: second.tournamentId });
    expect(result.error).toBeUndefined();
    expect(result.drawDefinition.drawName).toEqual('Second');
  });

  it('refuses a mutation through an ambiguous drawId and writes to neither record', () => {
    const { first, second, drawId } = sharedDrawId();
    tournamentEngine.setState([first, second]);
    const structureId = first.events[0].drawDefinitions[0].structures[0].structureId;
    const { positionAssignments } = tournamentEngine.getPositionAssignments({
      tournamentId: first.tournamentId,
      structureId,
      drawId,
    });
    const assigned = positionAssignments.find(({ participantId }: any) => participantId);

    const result: any = tournamentEngine.removeDrawPositionAssignment({
      drawPosition: assigned.drawPosition,
      structureId,
      drawId,
    });
    expect(result.error).toEqual(INVALID_VALUES);

    const after = tournamentEngine.getPositionAssignments({ tournamentId: first.tournamentId, structureId, drawId });
    expect(after.positionAssignments).toEqual(positionAssignments);
  });
});

describe('a draw that is not there', () => {
  it('reports a missing draw named beside a valid event', () => {
    const { tournamentRecord, eventIds } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4 }],
      setState: true,
    });
    const eventId = eventIds[0];

    let result: any = tournamentEngine.getEvent({ eventId, drawId: 'no-such-draw' });
    expect(result.error).toEqual(DRAW_DEFINITION_NOT_FOUND);
    expect(result.event).toBeUndefined();

    result = findEvent({ tournamentRecord, eventId, drawId: 'no-such-draw' });
    expect(result.error).toEqual(DRAW_DEFINITION_NOT_FOUND);
    expect(result.event).toBeUndefined();
  });

  it('resolves a planned flight to its event and tournament, without a draw', () => {
    const {
      eventIds: [eventId],
      tournamentRecord,
    } = mocksEngine.generateTournamentRecord({
      eventProfiles: [{ participantsProfile: { participantsCount: 16 } }],
      setState: true,
    });
    const generated: any = generateAndAttachFlights({ eventId, flightsCount: 2 });
    expect(generated.success).toEqual(true);
    const flightDrawId = generated.flightProfile.flights[0].drawId;

    let result: any = tournamentEngine.getEvent({ drawId: flightDrawId });
    expect(result.error).toBeUndefined();
    expect(result.event.eventId).toEqual(eventId);
    expect(result.drawDefinition).toBeUndefined();

    const { tournamentRecord: stored } = tournamentEngine.getTournament();
    result = findEvent({ tournamentRecord: stored, drawId: flightDrawId });
    expect(result.error).toBeUndefined();
    expect(result.event.eventId).toEqual(eventId);
    expect(result.drawDefinition).toBeUndefined();
    expect(result.tournamentId).toEqual(tournamentRecord.tournamentId);
  });
});

describe('publicFindDrawMatchUp', () => {
  const draw = () => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }], setState: true });
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    return { drawDefinition, matchUpId: drawDefinition.structures[0].matchUps[0].matchUpId };
  };

  it("leaves the caller's params unchanged and honours inContext: false", () => {
    const { drawDefinition, matchUpId } = draw();
    const params = { drawDefinition, matchUpId, inContext: false };
    const result: any = publicFindDrawMatchUp(params);
    expect(params.inContext).toEqual(false);
    expect(result.matchUp.matchUpId).toEqual(matchUpId);
    expect(result.matchUp.drawId).toBeUndefined();
  });

  it('hydrates by default', () => {
    const { drawDefinition, matchUpId } = draw();
    const result: any = publicFindDrawMatchUp({ drawDefinition, matchUpId });
    expect(result.matchUp.drawId).toEqual(drawDefinition.drawId);
  });

  it('returns the lookup error for a matchUp that is not in the draw', () => {
    const { drawDefinition } = draw();
    const result: any = publicFindDrawMatchUp({ drawDefinition, matchUpId: 'no-such-matchUp' });
    expect(result.error).toEqual(MATCHUP_NOT_FOUND);
    expect(result.matchUp).toBeUndefined();
  });
});

describe('resolveFromParameters STRUCTURE', () => {
  const draw = () => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }], setState: true });
    return tournamentEngine.getEvent({ drawId }).drawDefinition;
  };

  it('returns the structure that exists, even when an error is supplied', () => {
    const drawDefinition = draw();
    const structureId = drawDefinition.structures[0].structureId;
    const result: any = resolveFromParameters({ drawDefinition, structureId }, [
      { param: STRUCTURE, error: MISSING_VALUE },
    ]);
    expect(result.error).toBeUndefined();
    expect(result[STRUCTURE].structure.structureId).toEqual(structureId);
  });

  it('returns the supplied error for a missing structure', () => {
    const drawDefinition = draw();
    let result: any = resolveFromParameters({ drawDefinition, structureId: 'no-such-structure' }, [
      { param: STRUCTURE, error: MISSING_VALUE },
    ]);
    expect(result.error).toEqual(MISSING_VALUE);

    result = resolveFromParameters({ drawDefinition, structureId: 'no-such-structure' }, [{ param: STRUCTURE }]);
    expect(result.error).toEqual(STRUCTURE_NOT_FOUND);
  });
});

describe('publicFindMatchUp', () => {
  const setup = () => {
    const {
      drawIds: [drawId],
      tournamentRecord,
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }], setState: true });
    const matchUpId = tournamentEngine.allTournamentMatchUps().matchUps[0].matchUpId;
    return { drawId, matchUpId, tournamentRecord };
  };

  it("leaves the caller's params unchanged", () => {
    const { tournamentRecord, matchUpId } = setup();
    const params = { tournamentRecord, matchUpId, inContext: false };
    publicFindMatchUp(params);
    expect(params.inContext).toEqual(false);
  });

  it('honours an explicit inContext: false', () => {
    const { drawId, matchUpId } = setup();
    let result: any = tournamentEngine.findMatchUp({ drawId, matchUpId, inContext: false });
    expect(result.matchUp.matchUpId).toEqual(matchUpId);
    expect(result.matchUp.drawId).toBeUndefined();

    result = tournamentEngine.findMatchUp({ drawId, matchUpId });
    expect(result.matchUp.drawId).toEqual(drawId);
  });

  it('reports a matchUp that is not in the named draw', () => {
    const { drawId } = setup();
    const result: any = tournamentEngine.findMatchUp({ drawId, matchUpId: 'no-such-matchUp' });
    expect(result.error).toEqual(MATCHUP_NOT_FOUND);
    expect(result.matchUp).toBeUndefined();
  });
});

describe('an eventId and a drawId that disagree', () => {
  const twoEvents = () => {
    const { eventIds, drawIds, tournamentRecord } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4 }, { drawSize: 4 }],
      setState: true,
    });
    return { eventIds, drawIds, tournamentRecord };
  };

  it('refuses a draw that belongs to another event', () => {
    const { eventIds, drawIds } = twoEvents();
    const { tournamentRecord } = tournamentEngine.getTournament();

    let result: any = findEvent({ tournamentRecord, eventId: eventIds[0], drawId: drawIds[1] });
    expect(result.error).toEqual(INVALID_VALUES);
    expect(result.context).toMatchObject({ eventId: eventIds[0], drawId: drawIds[1] });
    expect(result.event).toBeUndefined();

    result = tournamentEngine.getEvent({ eventId: eventIds[0], drawId: drawIds[1] });
    expect(result.error).toEqual(INVALID_VALUES);
    expect(result.event).toBeUndefined();

    result = tournamentEngine.getEvent({ eventId: eventIds[1], drawId: drawIds[1] });
    expect(result.error).toBeUndefined();
    expect(result.drawDefinition.drawId).toEqual(drawIds[1]);
  });
});

describe('findTournamentId', () => {
  it('refuses an id held by more than one tournament unless the tournament is named', () => {
    const { first, second, drawId } = sharedDrawId();
    const tournamentRecords = { [first.tournamentId]: first, [second.tournamentId]: second };

    let result: any = findTournamentId({ tournamentRecords, drawId });
    expect(result.error).toEqual(INVALID_VALUES);
    expect(result.tournamentId).toBeUndefined();

    result = findTournamentId({ tournamentRecords, drawId, tournamentId: second.tournamentId });
    expect(result.tournamentId).toEqual(second.tournamentId);

    result = findTournamentId({ tournamentRecords, eventId: first.events[0].eventId });
    expect(result.tournamentId).toEqual(first.tournamentId);
  });

  it('passes the refusal on through findDrawDefinition', () => {
    const { first, second, drawId } = sharedDrawId();
    const tournamentRecords = { [first.tournamentId]: first, [second.tournamentId]: second };

    let result: any = findDrawDefinition({ tournamentRecords, drawId });
    expect(result.error).toEqual(INVALID_VALUES);
    expect(result.drawDefinition).toBeUndefined();

    result = findDrawDefinition({ tournamentRecords, drawId, tournamentId: second.tournamentId });
    expect(result.drawDefinition).toBe(second.events[0].drawDefinitions[0]);
  });
});
