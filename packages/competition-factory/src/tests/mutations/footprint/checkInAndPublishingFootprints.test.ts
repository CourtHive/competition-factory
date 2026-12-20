import { reduceRecordToFootprint } from '@Query/footprint/reduceRecordToFootprint';
import { getMutationFootprint } from '@Query/footprint/getMutationFootprint';
import { setSubscriptions } from '@Global/state/globalState';
import * as topicConstants from '@Constants/topicConstants';
import { afterEach, describe, expect, it } from 'vitest';
import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setRandomSource } from '@Tools/prng';
import { setClock } from '@Tools/clock';

// constants and types
import { FOOTPRINT_NOT_LOADED } from '@Constants/errorConditionConstants';
import type { RecordFootprint } from '@Query/footprint/collectFootprints';
import { MODIFY_EVENT, MUTATIONS } from '@Constants/topicConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';
import type { Tournament } from '@Types/tournamentTypes';

/**
 * The check-in and publishing declarations, checked against the engine as `mutationFootprints.test.ts` checks the
 * others, with two additions: the partial run is MARKED with its footprint, so the engine's own guard must accept it,
 * and every notice both runs announce is compared. Publishing writes little to the record; what a server acts on is
 * mostly what it announces (cache eviction, the read model's published flags), and a notice built from a missing part
 * of the record is a wrong answer as surely as a wrong write.
 */

const CLOCK = '2026-06-02T10:00:00.000Z';
const START_DATE = '2026-06-01';
const VOLATILE = new Set(['factory']);
const TOPICS = Object.values(topicConstants).filter((topic) => typeof topic === 'string') as string[];

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  setRandomSource();
  setClock();
});

const strip = (value: any): any => {
  if (Array.isArray(value)) return value.map(strip);
  if (!value || typeof value !== 'object') return value ?? null;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, v]) => !VOLATILE.has(key) && v !== undefined)
      .map(([key, v]) => [key, strip(v)]),
  );
};

// the MUTATIONS log echoes each method's params as the engine resolved them, the loaded record among them: what was
// loaded, not what the method read. Its method names and caller params are compared; the resolved state is not.
const RESOLVED = new Set(['tournamentRecord', 'tournamentRecords', 'drawDefinition', 'event', 'matchUp']);
const announced = (notices: Record<string, any[]>) => ({
  ...notices,
  [MUTATIONS]: notices[MUTATIONS]?.map(({ directives, ...rest }) => ({
    ...rest,
    directives: directives?.map(({ params, ...directive }: any) => ({
      ...directive,
      params: Object.fromEntries(Object.entries(params ?? {}).filter(([key]) => !RESOLVED.has(key))),
    })),
  })),
});

const shellOf = (record: any) => ({
  ...record,
  participants: undefined,
  events: record.events?.map((event: any) => ({ ...event, drawDefinitions: undefined })),
});
const drawsOf = (record: any) =>
  Object.fromEntries(
    (record.events ?? []).flatMap((event: any) => (event.drawDefinitions ?? []).map((d: any) => [d.drawId, d])),
  );
const participantsOf = (record: any) =>
  Object.fromEntries((record.participants ?? []).map((p: any) => [p.participantId, p]));

function fixture(publish: (engine: typeof tournamentEngine) => void = () => undefined): Tournament {
  mocksEngine.generateTournamentRecord({
    venueProfiles: [{ venueId: 'V1', courtsCount: 4, idPrefix: 'court' }],
    participantsProfile: { participantsCount: 64 },
    eventProfiles: [
      {
        eventId: 'E1',
        eventType: SINGLES,
        drawProfiles: [
          { drawId: 'D1', drawSize: 8 },
          { drawId: 'D2', drawSize: 8 },
        ],
      },
      { eventId: 'E2', eventType: DOUBLES, drawProfiles: [{ drawId: 'D3', drawSize: 4 }] },
      { eventId: 'E3', eventType: TEAM, drawProfiles: [{ drawId: 'D4', drawSize: 4 }] },
    ],
    endDate: '2026-06-07',
    startDate: START_DATE,
    setState: true,
    nonRandom: 1,
  });
  publish(tournamentEngine);
  return tournamentEngine.getTournament().tournamentRecord;
}

// one run of one method, from a copy of the record, with every notice it announces
function run(record: Tournament, method: string, params: any, footprint?: RecordFootprint) {
  setClock(CLOCK);
  setRandomSource(7);
  tournamentEngine.reset();
  tournamentEngine.setState(structuredClone(record));
  if (footprint) expect(tournamentEngine.loadedFootprint(footprint).success).toBe(true);
  const notices: Record<string, any[]> = {};
  setSubscriptions({
    subscriptions: Object.fromEntries(
      TOPICS.map((topic) => [topic, (payload: any[]) => (notices[topic] = [...(notices[topic] ?? []), ...payload])]),
    ),
  });
  const result: any = tournamentEngine[method](params);
  setSubscriptions({ subscriptions: {} });
  const after = tournamentEngine.getTournament().tournamentRecord;
  setRandomSource();
  setClock();
  return { result, after, notices };
}

// the whole-record run and the run on the record reduced to the declared footprint, which must agree
function expectParity(record: Tournament, method: string, params: any) {
  const footprint = getMutationFootprint({ methods: [{ method, params }] });
  expect(footprint.tournament).toEqual(false);

  const whole = run(record, method, params);
  const partial = run(reduceRecordToFootprint({ tournamentRecord: record, footprint }), method, params, footprint);

  // the same answer, the same announcements
  expect(strip(partial.result)).toEqual(strip(whole.result));
  expect(strip(announced(partial.notices))).toEqual(strip(announced(whole.notices)));
  expect(strip(shellOf(partial.after))).toEqual(strip(shellOf(whole.after)));
  const [partialDraws, wholeDraws] = [drawsOf(partial.after), drawsOf(whole.after)];
  for (const drawId of Object.keys(partialDraws))
    expect(strip(partialDraws[drawId])).toEqual(strip(wholeDraws[drawId]));
  const [partialParticipants, wholeParticipants] = [participantsOf(partial.after), participantsOf(whole.after)];
  for (const participantId of Object.keys(partialParticipants))
    expect(strip(partialParticipants[participantId])).toEqual(strip(wholeParticipants[participantId]));

  // no write outside the footprint
  const beforeDraws = drawsOf(record);
  for (const drawId of Object.keys(wholeDraws)) {
    if (partialDraws[drawId]) continue;
    expect([drawId, strip(wholeDraws[drawId])]).toEqual([drawId, strip(beforeDraws[drawId])]);
  }
  const beforeParticipants = participantsOf(record);
  for (const participantId of Object.keys(wholeParticipants)) {
    if (partialParticipants[participantId]) continue;
    expect([participantId, strip(wholeParticipants[participantId])]).toEqual([
      participantId,
      strip(beforeParticipants[participantId]),
    ]);
  }
  return { footprint, whole, partial };
}

// a first-round matchUp with both sides, and the individual a desk checks in (a pair's first member in doubles)
function desk(record: Tournament, drawId: string) {
  tournamentEngine.setState(structuredClone(record));
  const { matchUps } = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { drawIds: [drawId] } });
  const matchUp = matchUps.find((m: any) => !m.collectionId && m.sides?.every((side: any) => side.participantId));
  const sideParticipantId = matchUp.sides[0].participantId;
  const sideParticipant = tournamentEngine.getParticipants({
    participantFilters: { participantIds: [sideParticipantId] },
  }).participants[0];
  const participantId = sideParticipant.individualParticipantIds?.[0] ?? sideParticipantId;
  return { drawId, matchUpId: matchUp.matchUpId, participantId };
}

describe('check-in footprints: the matchUp draw and the participants it references', () => {
  const record = fixture();
  // a record with D1's participant already checked in, so a toggle checks out and an explicit state is a no-op
  const checkedIn = (() => {
    tournamentEngine.setState(structuredClone(record));
    expect(tournamentEngine.checkInParticipant(desk(record, 'D1')).success).toBe(true);
    return tournamentEngine.getTournament().tournamentRecord;
  })();

  it.each([
    ['toggle in, singles', 'toggleParticipantCheckInState', () => desk(record, 'D1'), record],
    ['toggle in, doubles individual', 'toggleParticipantCheckInState', () => desk(record, 'D3'), record],
    ['toggle out, singles', 'toggleParticipantCheckInState', () => desk(checkedIn, 'D1'), checkedIn],
    ['set in', 'setParticipantCheckInState', () => ({ ...desk(record, 'D1'), checkedIn: true }), record],
    [
      'set in, already in',
      'setParticipantCheckInState',
      () => ({ ...desk(checkedIn, 'D1'), checkedIn: true }),
      checkedIn,
    ],
    ['set out', 'setParticipantCheckInState', () => ({ ...desk(checkedIn, 'D1'), checkedIn: false }), checkedIn],
    [
      'set in, doubles individual',
      'setParticipantCheckInState',
      () => ({ ...desk(record, 'D3'), checkedIn: true }),
      record,
    ],
  ] as const)('%s: same answer on its footprint, no write outside it', (_name, method, params, from) => {
    const { footprint, whole } = expectParity(from, method, params());
    expect(footprint.shards).toEqual(['shell', 'draw', 'drawParticipants']);
    expect(whole.result.success).toBe(true);
  });

  it.each(['toggleParticipantCheckInState', 'setParticipantCheckInState'])(
    '%s without the draw participants: refused when marked, wrong when not',
    (method) => {
      const params = { ...desk(record, 'D3'), checkedIn: true };
      const declared = getMutationFootprint({ methods: [{ method, params }] });
      const narrower = { ...declared, shards: declared.shards.filter((shard) => shard !== 'drawParticipants') };
      const partial = reduceRecordToFootprint({ tournamentRecord: record, footprint: narrower });

      const marked = run(partial, method, params, narrower);
      expect(marked.result.error).toEqual(FOOTPRINT_NOT_LOADED);
      expect(marked.result.context.missing).toEqual(['drawParticipants']);

      // the guard is not what makes the shard necessary: unmarked, the method cannot find its pair
      const unmarked = run(partial, method, params);
      expect(unmarked.result.success).toBeUndefined();
      expect(run(record, method, params).result.success).toBe(true);
    },
  );
});

describe('publishing footprints', () => {
  // E1 published with the order of play and the participant list: the tournament stays published whatever one
  // unpublish removes
  const published = fixture((engine) => {
    expect(engine.publishEvent({ eventId: 'E1' }).success).toBe(true);
    expect(engine.publishEventSeeding({ eventId: 'E1', seedingScaleNames: ['U18'] }).success).toBe(true);
    expect(engine.publishOrderOfPlay({ scheduledDates: [START_DATE] }).success).toBe(true);
    expect(engine.publishParticipants({}).success).toBe(true);
    expect(engine.publishTournamentInfo({}).success).toBe(true);
  });
  // each with only one thing published, so unpublishing it takes the tournament dark (UNPUBLISH_TOURNAMENT)
  const onlyEvent = fixture((engine) => expect(engine.publishEvent({ eventId: 'E2' }).success).toBe(true));
  const onlyOrderOfPlay = fixture((engine) => expect(engine.publishOrderOfPlay({}).success).toBe(true));
  const onlyParticipants = fixture((engine) => expect(engine.publishParticipants({}).success).toBe(true));
  const onlyInfo = fixture((engine) => expect(engine.publishTournamentInfo({}).success).toBe(true));
  const unpublished = fixture();

  const displaySettings = {
    draws: {
      default: { scheduleDetails: [{ attributes: { courts: true }, dates: [START_DATE] }] },
      D1: { scheduleDetails: [{ attributes: { courts: false }, dates: [START_DATE] }] },
    },
  };

  it.each([
    ['publish order of play', 'publishOrderOfPlay', { scheduledDates: [START_DATE], eventIds: ['E1'] }, unpublished],
    [
      'publish order of play, date embargo',
      'publishOrderOfPlay',
      { dateEmbargoes: { [START_DATE]: CLOCK } },
      published,
    ],
    ['unpublish order of play', 'unPublishOrderOfPlay', {}, published],
    ['unpublish order of play, last published', 'unPublishOrderOfPlay', {}, onlyOrderOfPlay],
    ['publish participants', 'publishParticipants', { columns: { country: true } }, unpublished],
    ['unpublish participants', 'unPublishParticipants', {}, published],
    ['unpublish participants, last published', 'unPublishParticipants', {}, onlyParticipants],
    ['publish information', 'publishTournamentInfo', { eventIds: ['E1', 'E3'] }, unpublished],
    ['publish information, unknown event', 'publishTournamentInfo', { eventIds: ['E1', 'NONE'] }, unpublished],
    ['unpublish information', 'unPublishTournamentInfo', {}, published],
    ['unpublish information, last published', 'unPublishTournamentInfo', {}, onlyInfo],
    ['unpublish an event', 'unPublishEvent', { eventId: 'E1' }, published],
    ['unpublish an event, last published', 'unPublishEvent', { eventId: 'E2' }, onlyEvent],
    ['publish seeding', 'publishEventSeeding', { eventId: 'E3', seedingScaleNames: ['U18'] }, published],
    ['publish seeding, by draw', 'publishEventSeeding', { eventId: 'E1', drawId: 'D2', drawIds: ['D2'] }, published],
    ['unpublish seeding', 'unPublishEventSeeding', { eventId: 'E1' }, published],
    ['unpublish seeding, one scale', 'unPublishEventSeeding', { eventId: 'E1', seedingScaleNames: ['U18'] }, published],
    ['event display', 'setEventDisplay', { eventId: 'E1', displaySettings }, published],
    ['event display, unpublished event', 'setEventDisplay', { eventId: 'E3', displaySettings }, unpublished],
  ] as const)('%s: same answer and notices on its footprint, no write outside it', (_name, method, params, from) => {
    const { whole } = expectParity(from, method, params);
    // the scenario reaches the write it is about (an unknown event is refused by both runs alike)
    if ((params as any).eventIds?.includes('NONE')) expect(whole.result.error).toBeDefined();
    else expect(whole.result.success).toBe(true);
  });

  it('the dark-tournament scenarios do announce UNPUBLISH_TOURNAMENT, so the parity above covers it', () => {
    for (const [method, params, from] of [
      ['unPublishOrderOfPlay', {}, onlyOrderOfPlay],
      ['unPublishParticipants', {}, onlyParticipants],
      ['unPublishTournamentInfo', {}, onlyInfo],
      ['unPublishEvent', { eventId: 'E2' }, onlyEvent],
    ] as const) {
      const { partial } = expectParity(from, method, params);
      expect([method, partial.notices[topicConstants.UNPUBLISH_TOURNAMENT]?.length]).toEqual([method, 1]);
    }
  });

  it('declares the tournament-level methods on the shell and event-level ones on the shell, given an eventId', () => {
    const shell = { tournament: false, shards: ['shell'], drawIds: [], eventIds: [], wholeRecordMethods: [] };
    for (const method of ['publishOrderOfPlay', 'unPublishParticipants', 'unPublishTournamentInfo'])
      expect(getMutationFootprint({ methods: [{ method, params: {} }] })).toEqual(shell);
    for (const method of ['unPublishEvent', 'publishEventSeeding', 'unPublishEventSeeding']) {
      expect(getMutationFootprint({ methods: [{ method, params: { eventId: 'E1' } }] })).toEqual(shell);
      expect(getMutationFootprint({ methods: [{ method, params: { drawId: 'D1' } }] }).shards).toEqual([
        'shell',
        'draw',
      ]);
      expect(getMutationFootprint({ methods: [{ method, params: {} }] }).tournament).toBe(true);
    }
    expect(getMutationFootprint({ methods: [{ method: 'setEventDisplay', params: { eventId: 'E1' } }] })).toMatchObject(
      {
        shards: ['shell', 'eventDraws'],
        eventIds: ['E1'],
      },
    );
    expect(getMutationFootprint({ methods: [{ method: 'setEventDisplay', params: {} }] }).tournament).toBe(true);
    expect(getMutationFootprint({ methods: [{ method: 'publishEvent', params: { eventId: 'E1' } }] })).toMatchObject({
      tournament: true,
      wholeRecordMethods: ['publishEvent'],
    });
  });

  it('setEventDisplay on the shell alone: refused when marked, and its notice announces an event without draws when not', () => {
    const params = { eventId: 'E1', displaySettings };
    const shellOnly = getMutationFootprint({ methods: [{ method: 'unPublishEvent', params: { eventId: 'E1' } }] });
    const partial = reduceRecordToFootprint({ tournamentRecord: published, footprint: shellOnly });

    const marked = run(partial, 'setEventDisplay', params, shellOnly);
    expect(marked.result.error).toEqual(FOOTPRINT_NOT_LOADED);
    expect(marked.result.context.missing).toEqual(['eventDraws']);

    const whole = run(published, 'setEventDisplay', params);
    const unmarked = run(partial, 'setEventDisplay', params);
    expect(unmarked.result.success).toBe(true);
    const drawIdsOf = (notices: any) =>
      notices[MODIFY_EVENT]?.[0]?.event?.drawDefinitions?.map(({ drawId }: any) => drawId);
    expect(drawIdsOf(whole.notices)).toEqual(['D1', 'D2']);
    expect(drawIdsOf(unmarked.notices)).toEqual([]);
  });

  it("publishEvent stays whole: on its event's draws and every participant, its announced event data differs", () => {
    const params = { eventId: 'E1', returnEventData: true };
    const footprint = {
      tournament: false,
      shards: ['shell', 'eventDraws', 'participants'],
      drawIds: [],
      eventIds: ['E1'],
      wholeRecordMethods: [],
    } as RecordFootprint;
    const whole = run(unpublished, 'publishEvent', params);
    const partial = run(reduceRecordToFootprint({ tournamentRecord: unpublished, footprint }), 'publishEvent', params);
    expect(whole.result.success).toBe(true);
    expect(partial.result.success).toBe(true);
    // the record write agrees; the event data, which lists every event with its draw count, does not
    expect(strip(shellOf(partial.after))).toEqual(strip(shellOf(whole.after)));
    const counts = (result: any) =>
      result.eventData.tournamentInfo.eventInfo.map(({ eventId, drawDefinitionCount }: any) => [
        eventId,
        drawDefinitionCount ?? 0,
      ]);
    expect(counts(whole.result)).toEqual([
      ['E1', 2],
      ['E2', 1],
      ['E3', 1],
    ]);
    expect(counts(partial.result)).toEqual([
      ['E1', 2],
      ['E2', 0],
      ['E3', 0],
    ]);
  });
});
