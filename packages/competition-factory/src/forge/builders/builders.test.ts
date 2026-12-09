/**
 * Unit tests for the fluent builders facade (developer-JOY #6).
 *
 * Covers EventBuilder, ParticipantBuilder, and the `engine.build` mount.
 * Exercises every chainable verb + all three terminals (`toDirectives`,
 * `toRequest`, `create`) on the happy path AND the error path.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { EventBuilder, ParticipantBuilder } from './index';
import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';

// constants
import { DOUBLES, HYBRID, SINGLES, TEAM as TEAM_EVENT } from '@Constants/eventConstants';
import { INDIVIDUAL, PAIR, TEAM } from '@Constants/participantConstants';
import { MAIN, QUALIFYING } from '@Constants/drawDefinitionConstants';
import { DIRECT_ACCEPTANCE } from '@Constants/entryStatusConstants';
import { COMPETITOR, COACH } from '@Constants/participantRoles';
import { FEMALE, MALE } from '@Constants/genderConstants';
import { SEEDING } from '@Constants/scaleConstants';

describe('EventBuilder', () => {
  beforeEach(() => {
    mocksEngine.generateTournamentRecord({ setState: true });
  });

  it('event-type sugars: singles / doubles / team / hybrid set eventType', () => {
    expect(tournamentEngine.build.event().singles().toDirectives()[0].params.event.eventType).toBe(SINGLES);
    expect(tournamentEngine.build.event().doubles().toDirectives()[0].params.event.eventType).toBe(DOUBLES);
    expect(tournamentEngine.build.event().team().toDirectives()[0].params.event.eventType).toBe(TEAM_EVENT);
    expect(tournamentEngine.build.event().hybrid().toDirectives()[0].params.event.eventType).toBe(HYBRID);
  });

  it('team() takes a tieFormat object', () => {
    const fmt = { collectionDefinitions: [{ collectionId: 'x' }] };
    const fromObject: any = tournamentEngine.build.event().team(fmt).toDirectives()[0].params.event;
    expect(fromObject.tieFormat).toEqual(fmt);
    expect(fromObject.tieFormatName).toBeUndefined();
  });

  it('chained metadata setters compose onto the event payload', () => {
    const directives = tournamentEngine.build
      .event()
      .singles()
      .named('Senior Open')
      .gender(FEMALE)
      .category({ categoryName: 'U18', ageCategoryCode: 'U18' })
      .dates('2026-06-01', '2026-06-07')
      .toDirectives();

    const event = directives[0].params.event;
    expect(event.eventName).toBe('Senior Open');
    expect(event.gender).toBe(FEMALE);
    expect(event.category).toEqual({ categoryName: 'U18', ageCategoryCode: 'U18' });
    expect(event.startDate).toBe('2026-06-01');
    expect(event.endDate).toBe('2026-06-07');
  });

  it('tieFormat() takes a tieFormat object', () => {
    const fmt = { collectionDefinitions: [] };
    const objectForm: any = tournamentEngine.build.event().team().tieFormat(fmt).toDirectives()[0].params.event;
    expect(objectForm.tieFormat).toEqual(fmt);
  });

  it('seed in the constructor pre-fills eventName / category / dates', () => {
    const seeded = tournamentEngine.build.event({
      eventName: 'Seeded',
      category: { categoryName: 'OPEN' },
      startDate: '2026-07-01',
      endDate: '2026-07-08',
    });
    const event = seeded.singles().toDirectives()[0].params.event;
    expect(event.eventName).toBe('Seeded');
    expect(event.category).toEqual({ categoryName: 'OPEN' });
    expect(event.startDate).toBe('2026-07-01');
    expect(event.endDate).toBe('2026-07-08');
  });

  it('eventId is pre-assigned and stable across chain calls; drawIds reflects draw spec', () => {
    const b = tournamentEngine.build.event().singles();
    expect(b.eventId).toMatch(/[a-z0-9-]/i);
    expect(b.drawIds).toEqual([]);

    const sameId = b.eventId;
    b.draw(8);
    expect(b.eventId).toBe(sameId);
    expect(b.drawIds).toHaveLength(1);
  });

  it('draw() appends generateDrawDefinition (event resolved by eventId) + addDrawDefinition (piped drawDefinition)', () => {
    const directives = tournamentEngine.build.event().singles().draw(16, { drawName: 'Main' }).toDirectives();
    expect(directives.map((d: any) => d.method)).toEqual(['addEvent', 'generateDrawDefinition', 'addDrawDefinition']);
    expect(directives[1].params.drawSize).toBe(16);
    expect(directives[1].params.drawName).toBe('Main');
    expect(directives[1].params.eventId).toBe(directives[0].params.event.eventId);
    expect(directives[1].pipe).toBeUndefined();
    expect(directives[2].pipe).toEqual({ drawDefinition: true });
  });

  it('draw() throws when called twice on the same builder', () => {
    const b = tournamentEngine.build.event().singles().draw(8);
    expect(() => b.draw(16)).toThrow(/once per event in v1/);
  });

  it('entries() with defaults uses MAIN + DIRECT_ACCEPTANCE and skips enforce flags', () => {
    const directives = tournamentEngine.build.event().singles().entries(['p1', 'p2']).toDirectives();
    const entriesDirective = directives.find((d: any) => d.method === 'addEventEntries')!;
    expect(entriesDirective.params.entryStage).toBe(MAIN);
    expect(entriesDirective.params.entryStatus).toBe(DIRECT_ACCEPTANCE);
    expect('enforceGender' in entriesDirective.params).toBe(false);
    expect('enforceCategory' in entriesDirective.params).toBe(false);
  });

  it('entries() with full opts overrides defaults and passes enforce flags through', () => {
    const directives = tournamentEngine.build
      .event()
      .singles()
      .entries(['p1', 'p2'], { entryStage: QUALIFYING, enforceGender: false, enforceCategory: true })
      .toDirectives();
    const entriesDirective = directives.find((d: any) => d.method === 'addEventEntries')!;
    expect(entriesDirective.params.entryStage).toBe(QUALIFYING);
    expect(entriesDirective.params.enforceGender).toBe(false);
    expect(entriesDirective.params.enforceCategory).toBe(true);
  });

  it('toRequest() bundles directives + eventId + drawIds', () => {
    const built = tournamentEngine.build.event().singles().draw(4);
    const req = built.toRequest();
    expect(req.directives).toEqual(built.toDirectives());
    expect(req.eventId).toBe(built.eventId);
    expect(req.drawIds).toEqual(built.drawIds);
  });

  it('create() runs the executionQueue and returns success + ids', () => {
    const built = tournamentEngine.build.event().singles().draw(4);
    const result = built.create();
    expect(result.success).toBe(true);
    expect(result.error).toBeUndefined();
    expect(result.eventId).toBe(built.eventId);
    expect(result.drawIds).toEqual(built.drawIds);

    const events: any = tournamentEngine.getEvents();
    expect(events.events.some((e: any) => e.eventId === built.eventId)).toBe(true);
  });

  it('create() surfaces an error result when an underlying directive fails', () => {
    // drawSize 0 is rejected by generateDrawDefinition; the builder pipes the
    // failure into a BuildResult instead of throwing.
    const built = tournamentEngine.build.event().singles().draw(0);
    const result = built.create();
    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
  });
});

describe('ParticipantBuilder', () => {
  beforeEach(() => {
    mocksEngine.generateTournamentRecord({ setState: true });
  });

  it('individual() with a full person populates standard fields + INDIVIDUAL type', () => {
    const directives = tournamentEngine.build
      .participant()
      .individual({ givenName: 'Ada', familyName: 'Lovelace', sex: 'F', nationalityCode: 'GBR' })
      .toDirectives();
    const participant = directives[0].params.participant;
    expect(participant.participantType).toBe(INDIVIDUAL);
    expect(participant.participantRole).toBe(COMPETITOR);
    expect(participant.person.standardGivenName).toBe('Ada');
    expect(participant.person.standardFamilyName).toBe('Lovelace');
    expect(participant.person.sex).toBe('F');
    expect(participant.person.nationalityCode).toBe('GBR');
    expect(participant.person.personId).toBeDefined();
  });

  it('individual() honors a supplied personId', () => {
    const directives = tournamentEngine.build
      .participant()
      .individual({ givenName: 'Bo', familyName: 'Burnham', personId: 'P-12345' })
      .toDirectives();
    expect(directives[0].params.participant.person.personId).toBe('P-12345');
  });

  it('pair() builds a PAIR participant with individualParticipantIds + optional name', () => {
    const named = tournamentEngine.build.participant().pair(['i1', 'i2'], 'Doubles A').toDirectives();
    expect(named[0].params.participant.participantType).toBe(PAIR);
    expect(named[0].params.participant.individualParticipantIds).toEqual(['i1', 'i2']);
    expect(named[0].params.participant.participantName).toBe('Doubles A');

    const unnamed = tournamentEngine.build.participant().pair(['i1', 'i2']).toDirectives();
    expect(unnamed[0].params.participant.participantName).toBeUndefined();
  });

  it('team() supports name-only and name+ids variants', () => {
    const justName = tournamentEngine.build.participant().team('Vanguard').toDirectives();
    expect(justName[0].params.participant.participantType).toBe(TEAM);
    expect(justName[0].params.participant.participantName).toBe('Vanguard');
    expect(justName[0].params.participant.individualParticipantIds).toEqual([]);

    const withIds = tournamentEngine.build.participant().team('Vanguard', ['i1', 'i2', 'i3']).toDirectives();
    expect(withIds[0].params.participant.individualParticipantIds).toEqual(['i1', 'i2', 'i3']);
  });

  it('role() overrides the default COMPETITOR role', () => {
    const directives = tournamentEngine.build
      .participant()
      .individual({ givenName: 'X', familyName: 'Y' })
      .role(COACH)
      .toDirectives();
    expect(directives[0].params.participant.participantRole).toBe(COACH);
  });

  it('terminating without choosing a shape throws a descriptive error', () => {
    expect(() => tournamentEngine.build.participant().toDirectives()).toThrow(
      /\.individual\(\)\/\.pair\(\)\/\.team\(\)/,
    );
  });

  it('toRequest() bundles directives + participantId', () => {
    // personId fixed so structural comparison stays stable across two
    // buildParticipant() calls (UUID() runs per call otherwise).
    const b = tournamentEngine.build
      .participant()
      .individual({ givenName: 'C', familyName: 'D', personId: 'P-stable' });
    const req = b.toRequest();
    expect(req.directives).toEqual(b.toDirectives());
    expect(req.participantId).toBe(b.participantId);
  });

  it('create() runs the addParticipant directive and persists to state', () => {
    const b = tournamentEngine.build.participant().individual({ givenName: 'Grace', familyName: 'Hopper' });
    const result = b.create();
    expect(result.success).toBe(true);
    expect(result.participantId).toBe(b.participantId);

    const fetched: any = tournamentEngine.getParticipants();
    expect(fetched.participants.some((p: any) => p.participantId === b.participantId)).toBe(true);
  });

  it('create() surfaces an error result for a malformed participant (missing names)', () => {
    const b = tournamentEngine.build.participant().individual({} as any);
    const result = b.create();
    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
  });
});

describe('engine.build (BuildFacade)', () => {
  beforeEach(() => {
    mocksEngine.generateTournamentRecord({ setState: true });
  });

  it('engine.build.event() returns an EventBuilder bound to the engine', () => {
    expect(tournamentEngine.build.event()).toBeInstanceOf(EventBuilder);
  });

  it('engine.build.participant() returns a ParticipantBuilder bound to the engine', () => {
    expect(tournamentEngine.build.participant()).toBeInstanceOf(ParticipantBuilder);
  });

  it('seed argument to engine.build.event() flows through to toDirectives()', () => {
    const directives = tournamentEngine.build.event({ eventName: 'From Seed' }).singles().toDirectives();
    expect(directives[0].params.event.eventName).toBe('From Seed');
  });
});

describe('EventBuilder: entries land before the draw is generated', () => {
  const category = { categoryName: 'U16' };
  let participantIds: string[] = [];

  beforeEach(() => {
    mocksEngine.generateTournamentRecord({ participantsProfile: { participantsCount: 32 }, setState: true });
    participantIds = tournamentEngine
      .getParticipants({ participantFilters: { participantTypes: [INDIVIDUAL] } })
      .participants.map((p: any) => p.participantId);
    // U16 seedings for the first 8, so a draw for a U16 event has seeds to place
    const result = tournamentEngine.setParticipantScaleItems({
      scaleItemsWithParticipantIds: participantIds.slice(0, 8).map((participantId, index) => ({
        participantId,
        scaleItems: [
          { scaleType: SEEDING, eventType: SINGLES, scaleName: category.categoryName, scaleValue: index + 1 },
        ],
      })),
    });
    expect(result.success).toBe(true);
  });

  function drawOf(result: { eventId: string; drawIds: string[] }) {
    const { drawDefinition } = tournamentEngine.getEvent({ eventId: result.eventId, drawId: result.drawIds[0] });
    const structure = drawDefinition?.structures?.[0];
    return {
      drawEntryIds: (drawDefinition?.entries ?? []).map((e: any) => e.participantId).sort(),
      placedIds: (structure?.positionAssignments ?? [])
        .filter((a: any) => a.participantId)
        .map((a: any) => a.participantId)
        .sort(),
      seededIds: (structure?.seedAssignments ?? [])
        .filter((s: any) => s.participantId)
        .map((s: any) => s.participantId),
    };
  }

  it('entries enforceGender reaches the draw step too, so a gendered draw accepts what the entries accepted', () => {
    const plain: any[] = tournamentEngine.build.event().singles().draw(32).entries(participantIds).toDirectives();
    expect('enforceGender' in plain[2].params).toBe(false);

    const builder = tournamentEngine.build
      .event({ eventName: 'Mixed pool' })
      .singles()
      .gender(MALE)
      .entries(participantIds, { enforceGender: false })
      .draw(32);
    expect(builder.toDirectives()[2].params.enforceGender).toBe(false);

    const result = builder.create();
    expect(result.success).toBe(true);
    expect(drawOf(result).placedIds).toEqual([...participantIds].sort());
  });

  const ENTRIES_THEN_DRAW = ['addEvent', 'addEventEntries', 'generateDrawDefinition', 'addDrawDefinition'];

  it('the documented chain .draw(32, { seedsCount: 8 }).entries(ids) builds a draw positioned with the entrants', () => {
    const builder = tournamentEngine.build
      .event({ eventName: 'U16 Singles' })
      .singles()
      .draw(32, { seedsCount: 8 })
      .entries(participantIds);
    expect(builder.toDirectives().map((d: any) => d.method)).toEqual(ENTRIES_THEN_DRAW);

    const result = builder.create();
    expect(result.success).toBe(true);
    const { drawEntryIds, placedIds } = drawOf(result);
    expect(drawEntryIds).toEqual([...participantIds].sort());
    expect(placedIds).toEqual([...participantIds].sort());
  });

  it.each([
    ['draw() then entries()', (b: EventBuilder, ids: string[]) => b.draw(32, { seedsCount: 8 }).entries(ids)],
    ['entries() then draw()', (b: EventBuilder, ids: string[]) => b.entries(ids).draw(32, { seedsCount: 8 })],
  ])('%s: same directive order, every entrant positioned, 8 seeds placed', (_, chain) => {
    const builder = chain(
      tournamentEngine.build.event({ eventName: 'U16 Singles', category }).singles(),
      participantIds,
    );
    expect(builder.toDirectives().map((d: any) => d.method)).toEqual(ENTRIES_THEN_DRAW);

    const result = builder.create();
    expect(result.success).toBe(true);
    const { drawEntryIds, placedIds, seededIds } = drawOf(result);
    expect(drawEntryIds).toEqual([...participantIds].sort());
    expect(placedIds).toEqual([...participantIds].sort());
    expect(seededIds).toHaveLength(8);
    expect(seededIds.sort()).toEqual(participantIds.slice(0, 8).sort());
  });
});
