import { DRAW_ID, enter, matchUpAt, newDraw, played, storedAt } from './callExamples';
import { afterEach, describe, expect, it } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';

// constants
import { COMPLETED } from '@Constants/matchUpStatusConstants';

/**
 * What the published view of a tournament shows of its results: the participants of events that are not published
 * are listed without those events, and a note on a matchUp belongs to the people running the tournament.
 */

afterEach(() => tournamentEngine.reset());

const first = { roundNumber: 1, roundPosition: 1 };

describe('a note on a matchUp', () => {
  const notes = 'Played on court 4 after a rain delay';

  it('is written and removed by its own call, and the result stays as it was', () => {
    newDraw();
    enter(first, played(1));
    const { matchUpId } = matchUpAt(first);
    const result = () => {
      const { notes: _notes, updatedAt: _updatedAt, ...kept } = storedAt(first);
      return kept;
    };
    const before = result();

    expect(tournamentEngine.setMatchUpNotes({ drawId: DRAW_ID, matchUpId, notes }).success).toBe(true);
    expect(storedAt(first).notes).toEqual(notes);
    expect(result()).toStrictEqual(before);

    expect(tournamentEngine.setMatchUpNotes({ drawId: DRAW_ID, matchUpId, notes: '' }).success).toBe(true);
    expect(storedAt(first)).not.toHaveProperty('notes');
    expect(result()).toStrictEqual(before);
    expect(storedAt(first)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
  });

  it('is left out of everything read as published', () => {
    const { tournamentRecord } = newDraw();
    const eventId = tournamentRecord.events[0].eventId;
    enter(first, played(1));
    const { matchUpId } = matchUpAt(first);
    expect(tournamentEngine.setMatchUpNotes({ drawId: DRAW_ID, matchUpId, notes }).success).toBe(true);
    expect(tournamentEngine.publishEvent({ eventId }).success).toBe(true);
    const reads = [
      (usePublishState: boolean) => tournamentEngine.getEventData({ usePublishState, eventId }),
      (usePublishState: boolean) => tournamentEngine.allTournamentMatchUps({ inContext: true, usePublishState }),
      (usePublishState: boolean) => tournamentEngine.getParticipants({ withMatchUps: true, usePublishState }),
    ];
    for (const read of reads) {
      const published = JSON.stringify(read(true));
      expect(published).toContain(matchUpId);
      expect(published).not.toContain(notes);
    }
    expect(JSON.stringify(reads[1](false))).toContain(notes);
  });
});

describe('the published list of participants', () => {
  /** two events with eight players each, nobody in both; a result in each */
  function twoEvents() {
    tournamentEngine.reset();
    const generated = mocksEngine.generateTournamentRecord({
      drawProfiles: [
        { drawSize: 8, drawId: 'shown', eventId: 'shown-event', eventName: 'Shown' },
        { drawSize: 8, drawId: 'withheld', eventId: 'withheld-event', eventName: 'Withheld', uniqueParticipants: true },
      ],
      setState: true,
      nonRandom: 7,
    });
    expect(generated.error).toBeUndefined();
    enter({ ...first, drawId: 'shown' }, played(1));
    enter({ ...first, drawId: 'withheld' }, played(2));
    const everyone = tournamentEngine.getParticipants({ withEvents: true }).participants;
    const eventsOf = (participant: any) => participant.events.map((event: any) => event.eventId);
    expect(everyone.filter((participant: any) => eventsOf(participant).join() === 'shown-event')).toHaveLength(8);
    expect(everyone.filter((participant: any) => eventsOf(participant).join() === 'withheld-event')).toHaveLength(8);
    return everyone.length;
  }
  const listed = () =>
    tournamentEngine.getParticipants({
      usePublishState: true,
      withMatchUps: true,
      withEvents: true,
      withDraws: true,
    });
  const eventIds = (participant: any) => (participant.events ?? []).map((event: any) => event.eventId);

  it('keeps the players of an unpublished event in the list, with no event, draw or matchUp shown', () => {
    const everyone = twoEvents();
    expect(tournamentEngine.publishEvent({ eventId: 'shown-event' }).success).toBe(true);
    const { participants, matchUps } = listed();
    expect(participants).toHaveLength(everyone);
    const shown = participants.filter((participant: any) => eventIds(participant).length);
    const bare = participants.filter((participant: any) => !eventIds(participant).length);
    expect(shown).toHaveLength(8);
    expect(bare).toHaveLength(8);
    for (const participant of shown) {
      expect(eventIds(participant)).toEqual(['shown-event']);
      expect(participant.draws.map((draw: any) => draw.drawId)).toEqual(['shown']);
    }
    for (const participant of bare) {
      expect(participant.draws ?? []).toEqual([]);
      expect(participant.matchUps ?? []).toEqual([]);
    }
    expect(JSON.stringify({ participants, matchUps })).not.toContain('withheld');
    expect(matchUps.length).toBeGreaterThan(0);
    expect(matchUps.every((matchUp: any) => matchUp.drawId === 'shown')).toBe(true);
  });

  it('shows no event at all while nothing is published', () => {
    const everyone = twoEvents();
    const { participants, matchUps } = listed();
    expect(participants).toHaveLength(everyone);
    for (const participant of participants) expect(eventIds(participant)).toEqual([]);
    expect(matchUps ?? []).toEqual([]);
  });

  it('counts an event as published when only its seeding is published', () => {
    const everyone = twoEvents();
    expect(tournamentEngine.publishEventSeeding({ eventId: 'shown-event' }).success).toBe(true);
    const { participants } = listed();
    expect(participants).toHaveLength(everyone);
    const shown = participants.filter((participant: any) => eventIds(participant).length);
    expect(shown).toHaveLength(8);
    for (const participant of shown) expect(eventIds(participant)).toEqual(['shown-event']);
    expect(JSON.stringify(participants)).not.toContain('withheld');
  });

  it('shows no event against a player when only the information of the tournament is published', () => {
    const everyone = twoEvents();
    expect(tournamentEngine.publishParticipants().success).toBe(true);
    const { participants } = listed();
    expect(participants).toHaveLength(everyone);
    for (const participant of participants) expect(eventIds(participant)).toEqual([]);
  });
});
