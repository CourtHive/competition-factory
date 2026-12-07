import { buildFromSources } from '@Generators/ingestion/buildFromSources/buildFromSources';
import { describe, expect, it } from 'vitest';

// constants
import { INVALID_VALUES } from '@Constants/errorConditionConstants';

// A schedule matchUp as a public matchUps response carries it: context fields included.
function scheduleMatchUp(overrides: Record<string, any> = {}): any {
  return {
    matchUpId: 'm1',
    eventId: 'e1',
    eventName: 'Singles',
    drawId: 'd1',
    structureId: 's1',
    structureName: 'Main',
    stage: 'MAIN',
    stageSequence: 1,
    roundNumber: 1,
    roundPosition: 1,
    matchUpType: 'SINGLES',
    matchUpStatus: 'TO_BE_PLAYED',
    drawPositions: [1, 2],
    sides: [
      { sideNumber: 1, drawPosition: 1, participantId: 'p1', participant: { participantName: 'One Player' } },
      { sideNumber: 2, drawPosition: 2, participantId: 'p2', participant: { participantName: 'Two Player' } },
    ],
    ...overrides,
  };
}

function rebuiltMatchUps(record: any) {
  const out: any[] = [];
  const walk = (structures: any[] = []) => {
    for (const s of structures) {
      out.push(...(s.matchUps ?? []));
      walk(s.structures);
    }
  };
  for (const event of record.events ?? []) for (const draw of event.drawDefinitions ?? []) walk(draw.structures);
  return out;
}

describe('buildFromSources: tournament metadata', () => {
  it('keeps the source localTimeZone as localTimeZone', () => {
    const source = {
      tournamentPublicEventData: {
        eventData: { tournamentInfo: { tournamentId: 't1', localTimeZone: 'America/New_York' } },
      },
    };
    let result: any = buildFromSources([source]);
    expect(result.record.localTimeZone).toBe('America/New_York');
    expect(result.record.timeZone).toBeUndefined();
  });
});

describe('buildFromSources: matchUp schedule', () => {
  it('keeps courtOrder, calledAt, scoredTime and the assigned official', () => {
    const schedule = {
      scheduledDate: '2026-06-12',
      scheduledTime: '2026-06-12T10:00',
      courtId: 'c1',
      venueId: 'v1',
      courtOrder: 2,
      calledAt: '2026-06-12T10:05:00Z',
      scoredTime: '2026-06-12T11:30:00Z',
      official: 'official-1',
      courtName: 'Court 1',
    };
    const source = { tournamentMatchUps: { dateMatchUps: [scheduleMatchUp({ schedule })] } };
    let result: any = buildFromSources([source]);
    const [matchUp] = rebuiltMatchUps(result.record);
    expect(matchUp.schedule).toEqual({
      scheduledDate: '2026-06-12',
      scheduledTime: '2026-06-12T10:00',
      courtId: 'c1',
      venueId: 'v1',
      courtOrder: 2,
      calledAt: '2026-06-12T10:05:00Z',
      scoredTime: '2026-06-12T11:30:00Z',
      official: 'official-1',
    });
    // the caller's source is not changed
    expect(source.tournamentMatchUps.dateMatchUps[0].schedule.courtName).toBe('Court 1');
  });
});

describe('buildFromSources: participants named only by person', () => {
  it('keeps a side participant with a person name and no participantName, so no entry dangles', () => {
    const matchUp = scheduleMatchUp();
    matchUp.sides[1].participant = {
      participantType: 'INDIVIDUAL',
      person: { standardGivenName: 'Two', standardFamilyName: 'Player' },
    } as any;
    let result: any = buildFromSources([{ tournamentMatchUps: { dateMatchUps: [matchUp] } }]);
    const participantIds = (result.record.participants ?? []).map((p: any) => p.participantId);
    expect(participantIds).toContain('p2');
    const p2 = result.record.participants.find((p: any) => p.participantId === 'p2');
    expect(p2.person).toEqual({ standardGivenName: 'Two', standardFamilyName: 'Player' });
    const entryIds = result.record.events[0].drawDefinitions[0].entries.map((e: any) => e.participantId);
    for (const id of entryIds) expect(participantIds).toContain(id);
  });
});

describe('buildFromSources: unwrapped shapes the extractors accept', () => {
  it('classifies and ingests an unwrapped { matchUps } bag', () => {
    let result: any = buildFromSources([{ matchUps: [scheduleMatchUp()] }]);
    expect(result.classification).toEqual([{ index: 0, kind: 'matchups' }]);
    expect(result.unknownCount).toBe(0);
    expect(rebuiltMatchUps(result.record).map((m) => m.matchUpId)).toEqual(['m1']);
  });

  it('classifies and ingests an unwrapped { eventInfo } bag', () => {
    let result: any = buildFromSources([{ eventInfo: { eventId: 'e9', eventName: 'Doubles' } }]);
    expect(result.classification).toEqual([{ index: 0, kind: 'event-data' }]);
    expect(result.unknownCount).toBe(0);
    expect(result.record.events?.map((e: any) => e.eventId)).toEqual(['e9']);
  });
});

describe('buildFromSources: matchUps that cannot be placed are reported', () => {
  it('reports a schedule matchUp with no eventId', () => {
    const orphan = scheduleMatchUp({ matchUpId: 'm2', eventId: undefined, roundPosition: 2 });
    let result: any = buildFromSources([{ tournamentMatchUps: { dateMatchUps: [scheduleMatchUp(), orphan] } }]);
    expect(rebuiltMatchUps(result.record).map((m) => m.matchUpId)).toEqual(['m1']);
    expect(result.unplacedMatchUps).toEqual([{ matchUpId: 'm2', drawId: 'd1', structureId: 's1' }]);
  });

  it('reports a schedule matchUp with no structureId', () => {
    const orphan = scheduleMatchUp({ matchUpId: 'm2', structureId: undefined, roundPosition: 2 });
    let result: any = buildFromSources([{ tournamentMatchUps: { dateMatchUps: [scheduleMatchUp(), orphan] } }]);
    expect(rebuiltMatchUps(result.record).map((m) => m.matchUpId)).toEqual(['m1']);
    expect(result.unplacedMatchUps).toEqual([{ matchUpId: 'm2', eventId: 'e1', drawId: 'd1' }]);
  });

  it('reports a published draw matchUp with no structureId', () => {
    const placed = scheduleMatchUp();
    const orphan = scheduleMatchUp({ matchUpId: 'm2', structureId: undefined, roundPosition: 2 });
    const source = {
      tournamentPublicEventData: {
        eventData: {
          eventInfo: { eventId: 'e1', eventName: 'Singles' },
          drawsData: [
            {
              drawId: 'd1',
              drawName: 'Main',
              structures: [{ structureId: 's1', structureName: 'Main', roundMatchUps: { 1: [placed, orphan] } }],
            },
          ],
        },
      },
    };
    let result: any = buildFromSources([source]);
    expect(rebuiltMatchUps(result.record).map((m) => m.matchUpId)).toEqual(['m1']);
    expect(result.unplacedMatchUps).toEqual([{ matchUpId: 'm2', eventId: 'e1', drawId: 'd1' }]);
  });
});

describe('buildFromSources: a single object where a collection is expected is refused', () => {
  it('refuses a single matchUp object in place of dateMatchUps', () => {
    let result: any = buildFromSources([{ tournamentMatchUps: { dateMatchUps: scheduleMatchUp() } }]);
    expect(result.error).toEqual(INVALID_VALUES);
    expect(result.info).toContain('dateMatchUps');
    expect(result.record).toEqual({});
  });

  it('refuses a single matchUp object in place of matchUps', () => {
    let result: any = buildFromSources([{ matchUps: scheduleMatchUp() }]);
    expect(result.error).toEqual(INVALID_VALUES);
    expect(result.info).toContain('matchUps');
  });

  it('refuses a single participant object in place of participants', () => {
    const source = { tournamentParticipants: { participants: { participantId: 'p1', participantName: 'One' } } };
    let result: any = buildFromSources([source]);
    expect(result.error).toEqual(INVALID_VALUES);
    expect(result.info).toContain('participants');
  });

  it('refuses a single draw object in place of drawsData', () => {
    const source = {
      tournamentPublicEventData: {
        eventData: { eventInfo: { eventId: 'e1' }, drawsData: { drawId: 'd1', structures: [] } },
      },
    };
    let result: any = buildFromSources([source]);
    expect(result.error).toEqual(INVALID_VALUES);
    expect(result.info).toContain('drawsData');
  });

  it('refuses a single participant object in place of the event participants', () => {
    const source = {
      tournamentPublicEventData: {
        eventData: { eventInfo: { eventId: 'e1' }, drawsData: [] },
        participants: { participantId: 'p1', participantName: 'One' },
      },
    };
    let result: any = buildFromSources([source]);
    expect(result.error).toEqual(INVALID_VALUES);
    expect(result.info).toContain('participants');
  });
});

describe('buildFromSources: every stored schedule attribute', () => {
  it('keeps the stored schedule attributes and leaves the hydrated names behind', () => {
    const schedule = {
      scheduledDate: '2026-06-12',
      courtAnnotation: 'show court',
      homeParticipantId: 'p1',
      scorekeeper: 'scorer-1',
      timekeeper: 'timer-1',
      timeModifiers: ['NOT_BEFORE'],
      lock: { lockedAt: '2026-06-11T09:00:00Z' },
      allocatedCourts: [{ courtId: 'c1', venueId: 'v1', courtName: 'Court 1', venueName: 'Venue' }],
      venueName: 'Venue',
    };
    let result: any = buildFromSources([{ tournamentMatchUps: { dateMatchUps: [scheduleMatchUp({ schedule })] } }]);
    const [matchUp] = rebuiltMatchUps(result.record);
    expect(matchUp.schedule).toEqual({
      scheduledDate: '2026-06-12',
      courtAnnotation: 'show court',
      homeParticipantId: 'p1',
      scorekeeper: 'scorer-1',
      timekeeper: 'timer-1',
      timeModifiers: ['NOT_BEFORE'],
      lock: { lockedAt: '2026-06-11T09:00:00Z' },
      allocatedCourts: [{ courtId: 'c1', venueId: 'v1' }],
    });
    expect(schedule.allocatedCourts[0].courtName).toBe('Court 1');
  });
});

describe('buildFromSources: no draw is invented for a matchUp that names none', () => {
  it('reports a schedule matchUp with an eventId and no drawId instead of building a draw for it', () => {
    const orphan = scheduleMatchUp({ matchUpId: 'm2', drawId: undefined, roundPosition: 2 });
    let result: any = buildFromSources([{ tournamentMatchUps: { dateMatchUps: [scheduleMatchUp(), orphan] } }]);
    const drawIds = result.record.events.flatMap((e: any) => e.drawDefinitions.map((d: any) => d.drawId));
    expect(drawIds).toEqual(['d1']);
    expect(rebuiltMatchUps(result.record).map((m) => m.matchUpId)).toEqual(['m1']);
    expect(result.unplacedMatchUps).toEqual([
      { matchUpId: 'm2', eventId: 'e1', structureId: 's1', reason: 'no drawId' },
    ]);
  });
});

describe('buildFromSources: a single event object in tournamentInfo is refused', () => {
  it('refuses a single object in place of tournamentInfo.eventInfo', () => {
    const source = {
      tournamentPublicEventData: {
        eventData: { tournamentInfo: { tournamentId: 't1', eventInfo: { eventId: 'e1', eventName: 'Singles' } } },
      },
    };
    let result: any = buildFromSources([source]);
    expect(result.error).toEqual(INVALID_VALUES);
    expect(result.info).toContain('tournamentInfo.eventInfo');
    expect(result.record).toEqual({});
  });
});
