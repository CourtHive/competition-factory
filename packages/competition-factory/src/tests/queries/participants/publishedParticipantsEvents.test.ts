import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { describe, expect, it } from 'vitest';

// constants
import { RANKING, RATING, SEEDING } from '@Constants/scaleConstants';
import { SINGLES_EVENT, TEAM_EVENT } from '@Constants/eventConstants';
import {
  AD_HOC,
  COMPASS,
  CONSOLATION,
  FIRST_MATCH_LOSER_CONSOLATION,
  MAIN,
  QUALIFYING,
  ROUND_ROBIN,
  ROUND_ROBIN_WITH_PLAYOFF,
} from '@Constants/drawDefinitionConstants';

/**
 * `getParticipants({ usePublishState: true })` is the published view of the tournament's participants. Everybody in
 * the record is still listed, but nothing read from an event, draw, stage, structure or round that is not published
 * is: no event or draw entry, matchUp, opponent, schedule item, potential matchUp, conflict or statistic.
 *
 * Without `usePublishState` every one of those is returned, published or not.
 */

const FUTURE = '2999-01-01T00:00:00Z';
const PAST = '2000-01-01T00:00:00Z';
const DAY = '2026-09-12';

const SHOWN_EVENT = 'shown-event';
const HELD_EVENT = 'held-event';
const SOLO_EVENT = 'solo-event';
const SHOWN_DRAW = 'shown-draw';
const HELD_DRAW = 'held-draw';
const SOLO_DRAW = 'solo-draw';

const everyOption = {
  withPotentialMatchUps: true,
  withScheduleItems: true,
  scheduleAnalysis: true,
  withStatistics: true,
  withOpponents: true,
  withMatchUps: true,
  withSeeding: true,
  withEvents: true,
  withDraws: true,
};

// one option at a time, and all together
const optionSets: Record<string, boolean>[] = [
  ...Object.keys(everyOption).map((option) => ({ [option]: true })),
  { withRankingProfile: true },
  { withTeamMatchUps: true },
  { withScaleValues: true },
  { withIndividualParticipants: true },
  { convertExtensions: true, withEvents: true, withDraws: true },
  { returnParticipantMap: false, withEvents: true },
  everyOption,
];

const copy = <T>(value: T): T => structuredClone(value);
const copyOfRecord = () => makeDeepCopy(tournamentEngine.getTournament().tournamentRecord, false, true);

// a generated id, or two of them naming a schedule conflict
const ID_KEY = /^[0-9a-f-]{36}(\|[0-9a-f-]{36})?$/;

/**
 * What a published view may still name of what is not published, as `getEventData({ usePublishState: true })` does:
 * the publish state of a published event lists its draws, and a published matchUp keeps the stored ids of the
 * matchUps its winner and loser go to. Nothing else of those matchUps is given: not where or when they are played.
 */
const publishedContext = (path: string) =>
  path.startsWith('.eventsPublishStatuses.') || /\.(winner|loser)MatchUpId$/.test(path);
const withheldPaths = (value: unknown, ids: Set<string>) =>
  pathsNaming(value, ids).filter((path) => !publishedContext(path));

/** whether a key or a string value is one of the ids, or holds one: `SCALE.SEEDING.SINGLES.<eventId>` names its event */
const names = (text: string, ids: Set<string>) => ids.has(text) || [...ids].some((id) => text.includes(id));

/** where in a result any of the ids is found, as a key or within a value: each path once, without positions or ids */
function pathsNaming(value: unknown, ids: Set<string>, path = '', found = new Set<string>()): string[] {
  if (typeof value === 'string') {
    if (names(value, ids)) found.add(path);
  } else if (Array.isArray(value)) {
    value.forEach((item) => pathsNaming(item, ids, `${path}[]`, found));
  } else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      const named = names(key, ids);
      if (named) found.add(`${path}.{id}`);
      pathsNaming(item, ids, `${path}.${named || ID_KEY.test(key) ? '{id}' : key}`, found);
    }
  }
  return [...found].sort((a, b) => a.localeCompare(b));
}

const drawOf = (drawId: string) => tournamentEngine.getEvent({ drawId }).drawDefinition;
const matchUpsOf = (filter: Record<string, string[]>) =>
  tournamentEngine.allTournamentMatchUps({ matchUpFilters: filter }).matchUps as any[];

/** every id that names something of these draws: the draws, their structures and their matchUps */
function idsOfDraws(drawIds: string[]): Set<string> {
  const structureIds = drawIds.flatMap((drawId) =>
    (drawOf(drawId)?.structures ?? []).flatMap((structure: any) => [
      structure.structureId,
      ...(structure.structures ?? []).map((group: any) => group.structureId),
    ]),
  );
  const matchUpIds = matchUpsOf({ drawIds }).flatMap((matchUp) => [
    matchUp.matchUpId,
    ...(matchUp.tieMatchUps ?? []).map((line: any) => line.matchUpId),
  ]);
  return new Set([...drawIds, ...structureIds, ...matchUpIds]);
}

const idsOfStructure = (structureId: string, drawId: string) =>
  new Set([structureId, ...matchUpsOf({ drawIds: [drawId], structureIds: [structureId] }).map((m) => m.matchUpId)]);

/** half of each draw's first-round matchUps are given a time; every other matchUp has no schedule */
function scheduleSome(drawIds: string[]) {
  for (const drawId of drawIds) {
    const firstRound = matchUpsOf({ drawIds: [drawId] }).filter(
      ({ roundNumber, sides }) => roundNumber === 1 && sides?.every((side: any) => side.participantId),
    );
    firstRound.slice(0, Math.ceil(firstRound.length / 2)).forEach(({ matchUpId }, i) => {
      const schedule = { scheduledDate: DAY, scheduledTime: `1${i}:00` };
      const result = tournamentEngine.addMatchUpScheduleItems({ drawId, matchUpId, schedule });
      expect(result.success).toEqual(true);
    });
  }
}

/**
 * Three singles events. The first two share the same eight players; the third has four of its own. Half of the first
 * round of each is scheduled, and when `completed`, every matchUp has a result.
 */
function threeEvents({ completed = true } = {}) {
  mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount: 10 },
    drawProfiles: [
      { eventId: SHOWN_EVENT, drawId: SHOWN_DRAW, drawSize: 8, seedsCount: 2 },
      { eventId: HELD_EVENT, drawId: HELD_DRAW, drawSize: 8, seedsCount: 2 },
      { eventId: SOLO_EVENT, drawId: SOLO_DRAW, drawSize: 4, uniqueParticipants: true },
    ],
    completeAllMatchUps: completed,
    startDate: DAY,
    setState: true,
  });
  scheduleSome([SHOWN_DRAW, HELD_DRAW, SOLO_DRAW]);

  const entered = (eventId: string): string[] =>
    tournamentEngine.getEvent({ eventId }).event.entries.map((entry: any) => entry.participantId);
  const shown = entered(SHOWN_EVENT);
  const held = entered(HELD_EVENT);
  const solo = entered(SOLO_EVENT);
  const everybody: string[] = tournamentEngine.getParticipants().participants.map((p: any) => p.participantId);

  // the scenario: players in both events, players only in an event that is not published, and players in none
  const inBoth = shown.filter((participantId) => held.includes(participantId));
  const soloOnly = solo.filter((participantId) => !shown.includes(participantId) && !held.includes(participantId));
  const unentered = everybody.filter((id) => ![...shown, ...held, ...solo].includes(id));
  expect(inBoth.length).toBeGreaterThan(0);
  expect(soloOnly.length).toEqual(4);
  expect(unentered.length).toBeGreaterThan(0);

  const heldIds = new Set([HELD_EVENT, SOLO_EVENT, ...idsOfDraws([HELD_DRAW, SOLO_DRAW])]);
  return { heldIds, inBoth, soloOnly, unentered, everybody };
}

/** the same record without some of its events: what a reader who never knew of them would be given */
function withoutEvents(eventIds: string[]) {
  const tournamentRecord = copyOfRecord();
  tournamentRecord.events = tournamentRecord.events.filter((event: any) => !eventIds.includes(event.eventId));
  return tournamentRecord;
}

/** what the same call returns from another record; the engine is left holding the record it held */
function readFrom(tournamentRecord: any, params: any) {
  const held = copyOfRecord();
  tournamentEngine.setState(tournamentRecord);
  const result = copy(tournamentEngine.getParticipants(params));
  tournamentEngine.setState(held);
  return result;
}

/** seeding is published on its own: with it published, the published view of a published draw is the whole view */
const publishSeeding = () =>
  expect(tournamentEngine.publishEventSeeding({ eventId: SHOWN_EVENT }).success).toEqual(true);

const published = (params: any = everyOption) =>
  copy(tournamentEngine.getParticipants({ ...params, usePublishState: true }));

/** whom a participant filter keeps, with or without the publish state */
const listedIds = (participantFilters: any, usePublishState?: boolean): string[] =>
  tournamentEngine
    .getParticipants({ participantFilters, usePublishState })
    .participants.map((p: any) => p.participantId)
    .sort();

describe('an event that is not published', () => {
  it.each(optionSets)('is named nowhere in the published participants, with %o', (options) => {
    const { heldIds, everybody } = threeEvents();
    expect(tournamentEngine.publishEvent({ eventId: SHOWN_EVENT }).success).toEqual(true);

    const result = published(options);
    expect(result.success).toEqual(true);
    expect(pathsNaming(result, heldIds)).toEqual([]);

    // everybody is still a participant of the tournament
    expect(result.participants.map((p: any) => p.participantId).sort()).toEqual([...everybody].sort());
  });

  it.each([{ completed: true }, { completed: false }])(
    'leaves the published view as though the event were not in the record, when %o',
    (scenario) => {
      threeEvents(scenario);
      expect(tournamentEngine.publishEvent({ eventId: SHOWN_EVENT }).success).toEqual(true);
      publishSeeding();

      // nothing of the published event is lost, nothing is counted from the others: matchUps, opponents, schedule
      // items, potential matchUps, conflicts and statistics are those of the published event alone
      const expected = readFrom(withoutEvents([HELD_EVENT, SOLO_EVENT]), { ...everyOption, usePublishState: true });
      const result = published();
      expect(result).toEqual(expected);

      const unflagged = readFrom(withoutEvents([HELD_EVENT, SOLO_EVENT]), everyOption);
      expect(result.participants).toEqual(unflagged.participants);
      expect(result.matchUps).toEqual(unflagged.matchUps);
      expect(result.derivedDrawInfo).toEqual(unflagged.derivedDrawInfo);
      expect(result.derivedEventInfo).toEqual(unflagged.derivedEventInfo);

      // the control: the published event is there, with scheduled and unscheduled matchUps
      const withMatchUps = result.participants.filter((p: any) => p.matchUps.length);
      expect(withMatchUps.length).toEqual(8);
      expect(result.participants.some((p: any) => p.scheduleItems.length)).toEqual(true);
      expect(result.matchUps.some((matchUp: any) => !matchUp.schedule?.scheduledDate)).toEqual(true);
      expect(Object.keys(result.derivedEventInfo)).toEqual([SHOWN_EVENT]);
      expect(Object.keys(result.derivedDrawInfo)).toEqual([SHOWN_DRAW]);
    },
  );

  it('leaves a player who is only in that event looking like a player entered in nothing', () => {
    const { soloOnly, unentered } = threeEvents();
    expect(tournamentEngine.publishEvent({ eventId: SHOWN_EVENT }).success).toEqual(true);

    const { participants } = published();
    const byId = (participantId: string) => participants.find((p: any) => p.participantId === participantId);
    const derived = ({ participant: _p, participantId: _id, person: _person, ...rest }: any) => rest;
    const shape = (participantId: string) =>
      Object.fromEntries(
        Object.entries(derived(byId(participantId))).filter(([, value]) => Array.isArray(value) || value === 0),
      );

    for (const participantId of soloOnly) {
      expect(byId(participantId)).toBeDefined();
      expect(shape(participantId)).toEqual(shape(unentered[0]));
      expect(byId(participantId).events).toEqual([]);
      expect(byId(participantId).draws).toEqual([]);
      expect(byId(participantId).matchUps).toEqual([]);
      expect(byId(participantId).opponents).toEqual([]);
      expect(byId(participantId).scheduleItems).toEqual([]);
      expect(byId(participantId).statistics.every((statistic: any) => statistic.denominator === 0)).toEqual(true);
    }
  });

  it('is read by participant filters as an event that is not in the record', () => {
    const { soloOnly, inBoth } = threeEvents();
    expect(tournamentEngine.publishEvent({ eventId: SHOWN_EVENT }).success).toEqual(true);
    const ids = listedIds;

    for (const filter of [
      {},
      { positionedParticipants: true },
      { eventEntryStatuses: ['DIRECT_ACCEPTANCE'] },
      { drawEntryStatuses: ['DIRECT_ACCEPTANCE'] },
    ]) {
      // the control: without the flag the filter finds the event's players
      expect(ids({ ...filter, eventIds: [SOLO_EVENT] })).toEqual([...soloOnly].sort());
      // with it, the filter keeps whom it keeps for an event the record does not hold
      const unknownEvent = ids({ ...filter, eventIds: ['no-such-event'] });
      expect(ids({ ...filter, eventIds: [SOLO_EVENT] }, true)).toEqual(unknownEvent);
      expect(unknownEvent.some((participantId) => soloOnly.includes(participantId))).toEqual(
        !Object.keys(filter).length,
      );
    }

    for (const participantFilters of [
      { positionedParticipants: true },
      { eventEntryStatuses: ['DIRECT_ACCEPTANCE'] },
      { drawEntryStatuses: ['DIRECT_ACCEPTANCE'] },
    ]) {
      expect(ids(participantFilters).length).toEqual(12);
      expect(ids(participantFilters, true)).toEqual([...inBoth].sort());
    }

    // a published event filters as it does without the flag
    expect(ids({ eventIds: [SHOWN_EVENT] }, true)).toEqual(ids({ eventIds: [SHOWN_EVENT] }));
    expect(ids({ eventIds: [SHOWN_EVENT] }, true)).toEqual([...inBoth].sort());
  });

  it('is returned in full without usePublishState', () => {
    const { heldIds } = threeEvents();
    const before = copy(tournamentEngine.getParticipants(everyOption));
    expect(tournamentEngine.publishEvent({ eventId: SHOWN_EVENT }).success).toEqual(true);

    const after = copy(tournamentEngine.getParticipants(everyOption));
    expect(after.participants).toEqual(before.participants);
    expect(after.matchUps).toEqual(before.matchUps);
    expect(after.derivedDrawInfo).toEqual(before.derivedDrawInfo);
    expect(after.derivedEventInfo).toEqual(before.derivedEventInfo);

    // every kind of thing the published view withholds is here
    const paths = pathsNaming(after, heldIds);
    for (const path of [
      '.participants[].events[].eventId',
      '.participants[].draws[].drawId',
      '.participants[].draws[].opponents[].drawId',
      '.participants[].matchUps[].matchUpId',
      '.participants[].opponents[].eventId',
      '.participants[].scheduleItems[].matchUpId',
      '.derivedEventInfo.{id}',
      '.derivedDrawInfo.{id}',
      '.matchUps[].matchUpId',
      '.mappedMatchUps.{id}',
    ]) {
      expect(paths).toContain(path);
    }
  });

  it('is withheld when no event is published at all', () => {
    const { everybody } = threeEvents();
    const result = published();
    expect(result.participants.length).toEqual(everybody.length);
    expect(result.matchUps).toEqual([]);
    expect(result.derivedEventInfo).toEqual({});
    expect(result.derivedDrawInfo).toEqual({});
    for (const participant of result.participants) {
      expect(participant.events).toEqual([]);
      expect(participant.draws).toEqual([]);
      expect(participant.matchUps).toEqual([]);
      expect(participant.scheduleItems).toEqual([]);
    }
  });

  it('is withheld again once it is unpublished, and returned again once republished', () => {
    const { heldIds } = threeEvents();
    expect(tournamentEngine.publishEvent({ eventId: SHOWN_EVENT }).success).toEqual(true);
    expect(tournamentEngine.publishEvent({ eventId: HELD_EVENT }).success).toEqual(true);

    // the control: published, the event is in the view
    const paths = pathsNaming(published(), new Set([HELD_EVENT, HELD_DRAW]));
    expect(paths).toContain('.participants[].events[].eventId');
    expect(paths).toContain('.participants[].draws[].drawId');
    expect(paths).toContain('.participants[].scheduleItems[].drawId');
    const whilePublished = published();

    expect(tournamentEngine.unPublishEvent({ eventId: HELD_EVENT }).success).toEqual(true);
    expect(pathsNaming(published(), heldIds)).toEqual([]);
    expect(published()).toEqual(
      readFrom(withoutEvents([HELD_EVENT, SOLO_EVENT]), { ...everyOption, usePublishState: true }),
    );

    expect(tournamentEngine.publishEvent({ eventId: HELD_EVENT }).success).toEqual(true);
    expect(published().participants).toEqual(whilePublished.participants);
  });
});

describe('an event whose seeding alone is published', () => {
  it('lists the event entries and their seeding, and nothing of its draws', () => {
    const { everybody } = threeEvents();
    const drawIds = idsOfDraws([HELD_DRAW]);
    const seeds = (view: any) =>
      view.participants
        .map(
          (p: any) => p.events?.find((event: any) => event.eventId === HELD_EVENT)?.seedAssignments?.[MAIN]?.seedValue,
        )
        .filter(Boolean)
        .sort();

    expect(tournamentEngine.publishEvent({ eventId: SHOWN_EVENT }).success).toEqual(true);
    expect(published().derivedEventInfo[HELD_EVENT]).toBeUndefined();

    // seeding is published on its own: the event is then named, with the seeds of its draw
    expect(tournamentEngine.publishEventSeeding({ eventId: HELD_EVENT }).success).toEqual(true);
    const view = published();
    expect(Object.keys(view.derivedEventInfo).sort()).toEqual([HELD_EVENT, SHOWN_EVENT].sort());
    expect(seeds(view)).toEqual([1, 2]);
    expect(view.participants.filter((p: any) => p.events.some((e: any) => e.eventId === HELD_EVENT)).length).toEqual(8);
    expect(view.participants.length).toEqual(everybody.length);

    // none of its draws is published: no draw entry, matchUp, opponent, schedule item or statistic is read from them.
    // The one exception: a published seeding names its draw. A seed is assigned in a draw, and the seeding of a
    // participant is listed with the drawId as its scale name, here and in the participant map.
    expect(withheldPaths(view, drawIds)).toEqual([
      '.participantMap.{id}.participant.seedings.SINGLES[].scaleName',
      '.participants[].seedings.SINGLES[].scaleName',
    ]);
    const drawSeedings = view.participants.flatMap((p: any) => p.seedings?.SINGLES ?? []);
    expect(drawSeedings.map((seeding: any) => seeding.scaleName)).toEqual([HELD_DRAW, HELD_DRAW]);
    drawIds.delete(HELD_DRAW);
    expect(withheldPaths(view, drawIds)).toEqual([]);
    expect(Object.keys(view.derivedDrawInfo)).toEqual([SHOWN_DRAW]);
    expect(view.matchUps.every((matchUp: any) => matchUp.eventId === SHOWN_EVENT)).toEqual(true);
    for (const participant of view.participants) {
      expect(participant.draws.every((draw: any) => draw.drawId === SHOWN_DRAW)).toEqual(true);
      expect(participant.matchUps.every((matchUp: any) => matchUp.drawId === SHOWN_DRAW)).toEqual(true);
      expect(participant.opponents.every((opponent: any) => opponent.drawId === SHOWN_DRAW)).toEqual(true);
      expect(participant.scheduleItems.every((item: any) => item.drawId === SHOWN_DRAW)).toEqual(true);
      const winRatio = participant.statistics.find((statistic: any) => statistic.statCode === 'winRatio');
      expect(winRatio.denominator).toEqual(participant.matchUps.length);
    }

    expect(tournamentEngine.unPublishEventSeeding({ eventId: HELD_EVENT }).success).toEqual(true);
    expect(published().derivedEventInfo[HELD_EVENT]).toBeUndefined();
    expect(seeds(published())).toEqual([]);
  });
});

describe('a published event with draws that are not published', () => {
  // one event whose four players are placed in both of its draws
  const twoDraws = () => {
    mocksEngine.generateTournamentRecord({
      eventProfiles: [
        {
          eventId: SHOWN_EVENT,
          drawProfiles: [
            { drawId: SHOWN_DRAW, drawSize: 4 },
            { drawId: HELD_DRAW, drawSize: 4 },
          ],
        },
      ],
      completeAllMatchUps: true,
      startDate: DAY,
      setState: true,
    });
    scheduleSome([SHOWN_DRAW, HELD_DRAW]);
    return { heldIds: idsOfDraws([HELD_DRAW]) };
  };

  const expectOnlyShownDraw = (heldIds: Set<string>) => {
    const result = published();
    expect(withheldPaths(result, heldIds)).toEqual([]);

    // the published draw is whole: each player has its draw entry, matchUps, opponents and statistics, and no other
    const everything = copy(tournamentEngine.getParticipants(everyOption));
    expect(result.participants.length).toEqual(4);
    for (const participant of result.participants) {
      const full = everything.participants.find((p: any) => p.participantId === participant.participantId);
      const inShownDraw = ({ drawId }: any) => drawId === SHOWN_DRAW;
      expect(full.draws.length).toEqual(2);
      expect(participant.draws.map((draw: any) => draw.drawId)).toEqual([SHOWN_DRAW]);
      expect(participant.matchUps).toEqual(full.matchUps.filter(inShownDraw));
      // opponents are listed once each: here they are the opponents met in the published draw
      expect(participant.opponents.length).toBeGreaterThan(0);
      expect(participant.opponents.every(inShownDraw)).toEqual(true);
      expect(participant.draws[0].opponents).toEqual(participant.opponents);
      expect(participant.scheduleItems).toEqual(full.scheduleItems.filter(inShownDraw));
      expect(participant.matchUps.length).toBeGreaterThan(0);
      const winRatio = participant.statistics.find((statistic: any) => statistic.statCode === 'winRatio');
      expect(winRatio.denominator).toEqual(participant.matchUps.length);
      // the event is published, so the event entry stays
      expect(participant.events).toEqual(full.events);
    }
    expect(result.matchUps.length).toEqual(3);
    expect(result.matchUps).toEqual(everything.matchUps.filter(({ drawId }: any) => drawId === SHOWN_DRAW));
    expect(Object.keys(result.derivedDrawInfo)).toEqual([SHOWN_DRAW]);
    expect(result.participants.some((p: any) => p.scheduleItems.length)).toEqual(true);
  };

  it('returns only the published draw', () => {
    const { heldIds } = twoDraws();
    const result: any = tournamentEngine.publishEvent({ eventId: SHOWN_EVENT, drawIdsToAdd: [SHOWN_DRAW] });
    expect(result.success).toEqual(true);
    expectOnlyShownDraw(heldIds);

    // without the flag both draws are returned
    expect(Object.keys(tournamentEngine.getParticipants(everyOption).derivedDrawInfo).sort()).toEqual(
      [HELD_DRAW, SHOWN_DRAW].sort(),
    );
  });

  it('withholds a draw removed from a published event', () => {
    const { heldIds } = twoDraws();
    expect(tournamentEngine.publishEvent({ eventId: SHOWN_EVENT }).success).toEqual(true);
    expect(Object.keys(published().derivedDrawInfo).sort()).toEqual([HELD_DRAW, SHOWN_DRAW].sort());

    const result: any = tournamentEngine.publishEvent({ eventId: SHOWN_EVENT, drawIdsToRemove: [HELD_DRAW] });
    expect(result.success).toEqual(true);
    expectOnlyShownDraw(heldIds);
  });

  it('withholds a draw whose embargo has not lifted, and returns it once it has', () => {
    const { heldIds } = twoDraws();
    const publish = (embargo: string) =>
      tournamentEngine.publishEvent({
        drawDetails: {
          [SHOWN_DRAW]: { publishingDetail: { published: true } },
          [HELD_DRAW]: { publishingDetail: { published: true, embargo } },
        },
        removePriorValues: true,
        eventId: SHOWN_EVENT,
      });

    expect(publish(FUTURE).success).toEqual(true);
    expectOnlyShownDraw(heldIds);

    expect(publish(PAST).success).toEqual(true);
    publishSeeding();
    const result = published();
    expect(Object.keys(result.derivedDrawInfo).sort()).toEqual([HELD_DRAW, SHOWN_DRAW].sort());
    expect(result.matchUps.length).toEqual(6);
    expect(result.participants).toEqual(copy(tournamentEngine.getParticipants(everyOption)).participants);
  });

  it('keeps the event entries and nothing else when every draw is embargoed', () => {
    twoDraws();
    const result: any = tournamentEngine.publishEvent({
      drawDetails: {
        [SHOWN_DRAW]: { publishingDetail: { published: true, embargo: FUTURE } },
        [HELD_DRAW]: { publishingDetail: { published: true, embargo: FUTURE } },
      },
      eventId: SHOWN_EVENT,
    });
    expect(result.success).toEqual(true);

    const view = published();
    expect(withheldPaths(view, idsOfDraws([SHOWN_DRAW, HELD_DRAW]))).toEqual([]);
    expect(view.matchUps).toEqual([]);
    expect(view.derivedDrawInfo).toEqual({});
    for (const participant of view.participants) {
      expect(participant.events.map((event: any) => event.eventId)).toEqual([SHOWN_EVENT]);
      expect(participant.draws).toEqual([]);
      expect(participant.matchUps).toEqual([]);
      expect(participant.opponents).toEqual([]);
      expect(participant.scheduleItems).toEqual([]);
    }
  });
});

describe('a published draw with stages, structures and rounds that are not published', () => {
  it('withholds a stage that is not published', () => {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [
        {
          eventId: SHOWN_EVENT,
          drawId: SHOWN_DRAW,
          drawSize: 16,
          qualifyingProfiles: [{ structureProfiles: [{ qualifyingPositions: 4, drawSize: 8 }] }],
        },
      ],
      completeAllMatchUps: true,
      startDate: DAY,
      setState: true,
    });
    const structures = drawOf(SHOWN_DRAW).structures;
    const qualifying = structures.find((structure: any) => structure.stage === QUALIFYING);
    const main = structures.find((structure: any) => structure.stage === MAIN);
    const qualifyingIds = idsOfStructure(qualifying.structureId, SHOWN_DRAW);
    const playedQualifying = (participant: any) =>
      participant.matchUps?.some((matchUp: any) => matchUp.structureId === qualifying.structureId);
    const playedMain = (participant: any) =>
      participant.matchUps?.some((matchUp: any) => matchUp.structureId === main.structureId);

    const everything = copy(tournamentEngine.getParticipants(everyOption));
    const onlyQualifying = everything.participants
      .filter((p: any) => playedQualifying(p) && !playedMain(p))
      .map((p: any) => p.participantId);
    expect(onlyQualifying.length).toBeGreaterThan(0);
    const mainMatchUps = everything.matchUps.filter((matchUp: any) => matchUp.stage === MAIN);
    expect(mainMatchUps.length).toBeGreaterThan(0);
    expect(mainMatchUps.length).toBeLessThan(everything.matchUps.length);

    for (const embargo of [undefined, FUTURE]) {
      const result: any = tournamentEngine.publishEvent({
        drawDetails: {
          [SHOWN_DRAW]: {
            publishingDetail: { published: true },
            stageDetails: { [QUALIFYING]: { published: !!embargo, embargo }, [MAIN]: { published: true } },
          },
        },
        removePriorValues: true,
        eventId: SHOWN_EVENT,
      });
      expect(result.success).toEqual(true);

      const view = published();
      expect(withheldPaths(view, qualifyingIds)).toEqual([]);
      expect(view.derivedDrawInfo[SHOWN_DRAW].stages).toEqual([MAIN]);
      expect(view.derivedDrawInfo[SHOWN_DRAW].qualifyingPositionAssignments).toBeUndefined();
      expect(view.matchUps.every((matchUp: any) => matchUp.stage === MAIN)).toEqual(true);
      expect(view.matchUps.length).toEqual(mainMatchUps.length);

      for (const participant of view.participants) {
        // a player who lost in qualifying has no entry in the draw; the event entry stays
        if (onlyQualifying.includes(participant.participantId)) {
          expect(participant.draws).toEqual([]);
          expect(participant.matchUps).toEqual([]);
          expect(participant.events.length).toEqual(1);
        }
        // the main draw is as it is without the flag, less the qualifying matchUps of those who came through
        const full = everything.participants.find((p: any) => p.participantId === participant.participantId);
        expect(participant.matchUps).toEqual(full.matchUps.filter((matchUp: any) => matchUp.stage === MAIN));
      }
    }
  });

  it('withholds a structure that is not published', () => {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ eventId: SHOWN_EVENT, drawId: SHOWN_DRAW, drawSize: 8, drawType: COMPASS }],
      completeAllMatchUps: true,
      startDate: DAY,
      setState: true,
    });
    const structureIds: string[] = drawOf(SHOWN_DRAW).structures.map((structure: any) => structure.structureId);
    const [east, ...others] = structureIds;
    const otherIds = new Set(others.flatMap((structureId: string) => [...idsOfStructure(structureId, SHOWN_DRAW)]));
    expect(otherIds.size).toBeGreaterThan(others.length);

    const everything = copy(tournamentEngine.getParticipants(everyOption));
    const publish = (structureDetails: any) =>
      tournamentEngine.publishEvent({
        drawDetails: { [SHOWN_DRAW]: { publishingDetail: { published: true }, structureDetails } },
        removePriorValues: true,
        eventId: SHOWN_EVENT,
      });

    for (const structureDetails of [
      // only the first structure is listed, so the others are not published
      { [east]: { published: true } },
      Object.fromEntries([east, ...others].map((id) => [id, { published: id === east }])),
      Object.fromEntries(
        [east, ...others].map((id) => [id, { published: true, embargo: id === east ? PAST : FUTURE }]),
      ),
    ]) {
      expect(publish(structureDetails).success).toEqual(true);
      const view = published();
      expect(withheldPaths(view, otherIds)).toEqual([]);
      expect(view.matchUps.length).toEqual(7);
      expect(view.derivedDrawInfo[SHOWN_DRAW].orderedStructureIds).toEqual([east]);

      for (const participant of view.participants) {
        const full = everything.participants.find((p: any) => p.participantId === participant.participantId);
        expect(participant.matchUps).toEqual(full.matchUps.filter((matchUp: any) => matchUp.structureId === east));
        expect(participant.draws.length).toEqual(full.draws.length);
      }
    }
  });

  it('returns a round robin whose container is the structure published', () => {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ eventId: SHOWN_EVENT, drawId: SHOWN_DRAW, drawSize: 8, drawType: ROUND_ROBIN }],
      completeAllMatchUps: true,
      startDate: DAY,
      setState: true,
    });
    const [container] = drawOf(SHOWN_DRAW).structures;
    const publish = (isPublished: boolean) =>
      tournamentEngine.publishEvent({
        drawDetails: {
          [SHOWN_DRAW]: {
            publishingDetail: { published: true },
            structureDetails: { [container.structureId]: { published: isPublished } },
          },
        },
        removePriorValues: true,
        eventId: SHOWN_EVENT,
      });

    expect(publish(true).success).toEqual(true);
    publishSeeding();
    const everything = copy(tournamentEngine.getParticipants({ ...everyOption, withRankingProfile: true }));
    const view = published({ ...everyOption, withRankingProfile: true });
    expect(view.matchUps.length).toEqual(12);
    expect(view.participants).toEqual(everything.participants);

    expect(publish(false).success).toEqual(true);
    const withheld = published({ ...everyOption, withRankingProfile: true });
    expect(withheld.matchUps).toEqual([]);
    const withheldIds = idsOfDraws([SHOWN_DRAW]);
    withheldIds.delete(SHOWN_DRAW);
    expect(withheldPaths(withheld, withheldIds)).toEqual([]);
    expect(withheld.participants.every((p: any) => !p.draws.length && !p.matchUps.length)).toEqual(true);
  });

  it('withholds the rounds of an ad hoc structure beyond its round limit', () => {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [
        { eventId: SHOWN_EVENT, drawId: SHOWN_DRAW, drawType: AD_HOC, drawSize: 8, roundsCount: 3, automated: true },
      ],
      completeAllMatchUps: true,
      startDate: DAY,
      setState: true,
    });
    const structureId = drawOf(SHOWN_DRAW).structures[0].structureId;
    const result: any = tournamentEngine.publishEvent({
      drawDetails: { [SHOWN_DRAW]: { structureDetails: { [structureId]: { published: true, roundLimit: 2 } } } },
      eventId: SHOWN_EVENT,
    });
    expect(result.success).toEqual(true);

    const everything = copy(tournamentEngine.getParticipants(everyOption));
    expect(everything.matchUps.map((matchUp: any) => matchUp.roundNumber).sort()).toContain(3);

    const view = published();
    expect(view.matchUps.length).toEqual(8);
    expect(view.matchUps.every((matchUp: any) => matchUp.roundNumber <= 2)).toEqual(true);
    for (const participant of view.participants) {
      expect(participant.matchUps.length).toEqual(2);
      expect(participant.opponents.length).toBeLessThanOrEqual(2);
      const winRatio = participant.statistics.find((statistic: any) => statistic.statCode === 'winRatio');
      expect(winRatio.denominator).toEqual(2);
    }
  });

  it('withholds the time of a round whose schedule is embargoed, and nothing of an unscheduled matchUp', () => {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ eventId: SHOWN_EVENT, drawId: SHOWN_DRAW, drawSize: 4 }],
      startDate: DAY,
      setState: true,
    });
    scheduleSome([SHOWN_DRAW]);
    const structureId = drawOf(SHOWN_DRAW).structures[0].structureId;
    const publish = (embargo: string) =>
      tournamentEngine.publishEvent({
        drawDetails: {
          [SHOWN_DRAW]: {
            structureDetails: {
              [structureId]: { published: true, scheduledRounds: { 1: { published: true, embargo } } },
            },
          },
        },
        removePriorValues: true,
        eventId: SHOWN_EVENT,
      });
    const times = (view: any) =>
      view.participants.flatMap((p: any) => p.scheduleItems.map((item: any) => item.scheduledTime)).filter(Boolean);
    const matchUpTimes = (view: any) =>
      view.matchUps.map((matchUp: any) => matchUp.schedule?.scheduledTime).filter(Boolean);

    expect(publish(FUTURE).success).toEqual(true);
    // the control: the time is stored, and returned without the flag
    expect(times(tournamentEngine.getParticipants(everyOption))).toEqual(['10:00', '10:00']);

    const embargoed = published();
    expect(times(embargoed)).toEqual([]);
    expect(matchUpTimes(embargoed)).toEqual([]);
    // the date stays, as it does in the published order of play
    expect(embargoed.participants.filter((p: any) => p.scheduleItems.length).length).toEqual(2);
    // the matchUps themselves are published: scheduled or not, each is listed for its players
    expect(embargoed.matchUps.length).toEqual(3);
    expect(embargoed.participants.filter((p: any) => p.matchUps.length).length).toEqual(4);

    expect(publish(PAST).success).toEqual(true);
    publishSeeding();
    const lifted = published();
    expect(times(lifted)).toEqual(['10:00', '10:00']);
    expect(matchUpTimes(lifted)).toEqual(['10:00']);
    expect(lifted.participants).toEqual(copy(tournamentEngine.getParticipants(everyOption)).participants);
  });
});

describe('a team event that is not published', () => {
  it('names neither its duals nor their lines for the teams or their players', () => {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [
        { eventId: SHOWN_EVENT, drawId: SHOWN_DRAW, drawSize: 4, eventType: TEAM_EVENT },
        { eventId: HELD_EVENT, drawId: HELD_DRAW, drawSize: 4, eventType: TEAM_EVENT, uniqueParticipants: true },
      ],
      completeAllMatchUps: true,
      startDate: DAY,
      setState: true,
    });
    scheduleSome([SHOWN_DRAW, HELD_DRAW]);
    const heldIds = new Set([HELD_EVENT, ...idsOfDraws([HELD_DRAW])]);
    expect(tournamentEngine.publishEvent({ eventId: SHOWN_EVENT }).success).toEqual(true);

    const options = { ...everyOption, withTeamMatchUps: true };
    // the control: without the flag the lines of the event's duals are listed for their players
    expect(pathsNaming(copy(tournamentEngine.getParticipants(options)), heldIds)).toContain(
      '.participants[].matchUps[].matchUpId',
    );

    const view = published(options);
    expect(pathsNaming(view, heldIds)).toEqual([]);
    expect(view).toEqual(readFrom(withoutEvents([HELD_EVENT]), { ...options, usePublishState: true }));
    // three duals, each with its lines
    expect(view.matchUps.filter((matchUp: any) => matchUp.matchUpType === TEAM_EVENT).length).toEqual(3);
    expect(view.matchUps.length).toBeGreaterThan(3);
    expect(view.participants.filter((p: any) => p.matchUps.length).length).toBeGreaterThan(4);
  });
});

const unflagged = (params: any = everyOption) => copy(tournamentEngine.getParticipants(params));
const stageOf = (stage: string) => drawOf(SHOWN_DRAW).structures.find((structure: any) => structure.stage === stage);
const playersOf = (matchUp: any): string[] => (matchUp.sides ?? []).map((side: any) => side.participantId);

function complete(matchUps: any[]) {
  const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-2', winningSide: 1 });
  for (const { matchUpId, drawId } of matchUps) {
    expect(tournamentEngine.setMatchUpStatus({ matchUpId, drawId, outcome }).success).toEqual(true);
  }
}

describe('the next matchUps of a published matchUp', () => {
  const nextOptions: Record<string, any>[] = [
    { withMatchUps: true, withPotentialMatchUps: true },
    { withMatchUps: true, scheduleAnalysis: true },
    { ...everyOption, withRankingProfile: true },
    { ...everyOption, matchUpFilters: { roundNumbers: [1, 2] } },
  ];

  /**
   * A first match loser consolation draw of eight. Every matchUp of its first two rounds has a time, and the
   * consolation first round is played before a player of the main first round has recovered. With `firstRoundPlayed`
   * the consolation structure has its players.
   */
  function consolationDraw({ firstRoundPlayed = false } = {}) {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [
        { eventId: SHOWN_EVENT, drawId: SHOWN_DRAW, drawSize: 8, drawType: FIRST_MATCH_LOSER_CONSOLATION },
      ],
      startDate: DAY,
      setState: true,
    });
    const main = stageOf(MAIN);
    const consolation = stageOf(CONSOLATION);
    const inRound = (structure: any, roundNumber: number) =>
      matchUpsOf({ drawIds: [SHOWN_DRAW], structureIds: [structure.structureId] }).filter(
        (matchUp) => matchUp.roundNumber === roundNumber,
      );
    const scheduleAt = (matchUps: any[], scheduledTime: string) => {
      for (const { matchUpId } of matchUps) {
        const schedule = { scheduledDate: DAY, scheduledTime };
        const result = tournamentEngine.addMatchUpScheduleItems({ drawId: SHOWN_DRAW, matchUpId, schedule });
        expect(result.success).toEqual(true);
      }
    };
    scheduleAt(inRound(main, 1), '09:00');
    scheduleAt(inRound(consolation, 1), '09:30');
    scheduleAt(inRound(main, 2), '15:00');
    scheduleAt(inRound(consolation, 2), '15:30');
    if (firstRoundPlayed) complete(inRound(main, 1));

    const publishOnly = (stage: string) =>
      tournamentEngine.publishEvent({
        drawDetails: {
          [SHOWN_DRAW]: { publishingDetail: { published: true }, stageDetails: { [stage]: { published: true } } },
        },
        removePriorValues: true,
        eventId: SHOWN_EVENT,
      });
    return { main, consolation, publishOnly };
  }

  const pairKey = (pair: any[]) =>
    pair
      .map((potential) => potential.participantId)
      .filter(Boolean)
      .join('|');

  /** the shown structure's matchUps are those of the whole view, less everything a matchUp that is not shown left */
  function expectNothingOfWithheld(shown: any, withheld: any[], options: any) {
    const withheldIds = new Set(withheld.flatMap(({ structureId }) => [...idsOfStructure(structureId, SHOWN_DRAW)]));
    const everything = unflagged(options);
    const view = published(options);
    expect(withheldPaths(view, withheldIds)).toEqual([]);

    const wholeShown = everything.matchUps.filter((matchUp: any) => matchUp.structureId === shown.structureId);
    expect(wholeShown.length).toBeGreaterThan(0);
    expect(view.matchUps.map((matchUp: any) => matchUp.matchUpId)).toEqual(wholeShown.map((m: any) => m.matchUpId));
    const shownPairs = wholeShown.map((matchUp: any) => playersOf(matchUp).filter(Boolean).join('|'));

    for (const matchUp of view.matchUps) {
      const whole = wholeShown.find(({ matchUpId }: any) => matchUpId === matchUp.matchUpId);
      for (const next of ['winnerTo', 'loserTo']) {
        const kept = withheldIds.has(whole[next]?.matchUpId) ? undefined : whole[next]?.matchUpId;
        expect(matchUp[next]?.matchUpId).toEqual(kept);
        expect(matchUp[next]?.structureId).toEqual(kept && shown.structureId);
      }
      const conflict = whole.schedule?.scheduleConflict;
      expect(matchUp.schedule?.scheduleConflict).toEqual(withheldIds.has(conflict) ? undefined : conflict);
      // the pairs that may come to this matchUp: only those of matchUps that are shown
      const pairs = (whole.potentialParticipants ?? []).filter((pair: any) => shownPairs.includes(pairKey(pair)));
      expect(matchUp.potentialParticipants ?? []).toEqual(pairs);
      expect(mappedPotentials(view, matchUp.matchUpId)).toEqual(pairs);
    }
    return { everything, view, wholeShown, withheldIds };
  }
  const mappedPotentials = (view: any, matchUpId: string) => view.mappedMatchUps[matchUpId].potentialParticipants ?? [];

  it.each(nextOptions)('do not tell where or when a matchUp of a withheld stage is played, with %o', (options) => {
    const { main, consolation, publishOnly } = consolationDraw();
    expect(publishOnly(MAIN).success).toEqual(true);
    const { everything, view, wholeShown } = expectNothingOfWithheld(main, [consolation], options);

    // the control: read whole, a main matchUp says where and when its loser plays next
    const loserTo = wholeShown.map((matchUp: any) => matchUp.loserTo).filter(Boolean);
    expect(loserTo.some((next: any) => next.structureId === consolation.structureId)).toEqual(true);
    expect(loserTo.some((next: any) => next.schedule?.scheduledTime === '09:30')).toEqual(true);
    expect(loserTo.some((next: any) => next.structureName)).toEqual(true);
    expect(everything.matchUps.length).toBeGreaterThan(view.matchUps.length);

    // nothing of it is left, and the stored id of the next matchUp is, as in the published draw
    expect(view.matchUps.every((matchUp: any) => !matchUp.loserTo)).toEqual(true);
    expect(view.matchUps.some((matchUp: any) => matchUp.loserMatchUpId)).toEqual(true);
    // within the published stage a matchUp still says where its winner goes
    expect(view.matchUps.filter((matchUp: any) => matchUp.winnerTo?.schedule?.scheduledTime).length).toEqual(4);
  });

  it.each(nextOptions)('do not tell who meets whom in a withheld stage, with %o', (options) => {
    const { main, consolation, publishOnly } = consolationDraw();
    expect(publishOnly(CONSOLATION).success).toEqual(true);
    const { everything, view, wholeShown, withheldIds } = expectNothingOfWithheld(consolation, [main], options);

    // the control: read whole, the pairs of the main first round are the potential players of the consolation
    const potentials = (result: any) => result.participants.flatMap((p: any) => p.potentialMatchUps ?? []);
    expect(wholeShown.some((matchUp: any) => matchUp.potentialParticipants?.length)).toEqual(true);
    expect(potentials(everything).length).toBeGreaterThan(0);
    if (options.scheduleAnalysis) {
      expect(wholeShown.some((matchUp: any) => withheldIds.has(matchUp.schedule?.scheduleConflict))).toEqual(true);
      expect(everything.participantIdsWithConflicts.length).toBeGreaterThan(0);
      expect(view.participantIdsWithConflicts).toEqual([]);
    }

    // nobody is placed in the consolation yet: nothing says who may come to it, or when they would play
    expect(view.matchUps.every((matchUp: any) => !matchUp.potentialParticipants)).toEqual(true);
    expect(potentials(view)).toEqual([]);
    for (const participant of view.participants) {
      expect(participant.scheduleItems ?? []).toEqual([]);
      expect(participant.scheduleConflicts ?? []).toEqual([]);
    }
  });

  it('list a player placed in the published stage, and nobody who may come from a withheld one', () => {
    const { main, consolation, publishOnly } = consolationDraw({ firstRoundPlayed: true });
    expect(publishOnly(CONSOLATION).success).toEqual(true);
    const options = { ...everyOption, withRankingProfile: true };
    const { view, wholeShown } = expectNothingOfWithheld(consolation, [main], options);

    // the control: read whole, the pairs of the main second round are the potential players of the consolation
    const pairsOf = (matchUps: any[]) => matchUps.flatMap((matchUp: any) => matchUp.potentialParticipants ?? []);
    expect(pairsOf(wholeShown).length).toBeGreaterThan(0);
    expect(pairsOf(view.matchUps)).toEqual([]);
    expect(view.participants.every((p: any) => !p.potentialMatchUps.length)).toEqual(true);

    // a player of the consolation has the draw entry and the consolation matchUp; nobody else has either
    const firstRound = view.matchUps.filter((matchUp: any) => matchUp.roundNumber === 1).flatMap(playersOf);
    expect(firstRound.length).toEqual(4);
    for (const participant of view.participants) {
      const placed = firstRound.includes(participant.participantId);
      expect(participant.draws.map((draw: any) => draw.drawId)).toEqual(placed ? [SHOWN_DRAW] : []);
      expect(participant.matchUps.length).toEqual(placed ? 1 : 0);
    }
    expect(view.derivedDrawInfo[SHOWN_DRAW].linksCount).toEqual(0);
    expect(unflagged(options).derivedDrawInfo[SHOWN_DRAW].linksCount).toBeGreaterThan(0);
  });

  it('keep the pairs of the matchUps that are shown', () => {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ eventId: SHOWN_EVENT, drawId: SHOWN_DRAW, drawSize: 8, drawType: COMPASS }],
      startDate: DAY,
      setState: true,
    });
    const [east, west, ...others] = drawOf(SHOWN_DRAW).structures;
    const firstRound = (structureId: string) =>
      matchUpsOf({ drawIds: [SHOWN_DRAW], structureIds: [structureId] }).filter((m) => m.roundNumber === 1);
    complete(firstRound(east.structureId));
    const result: any = tournamentEngine.publishEvent({
      drawDetails: {
        [SHOWN_DRAW]: {
          structureDetails: { [west.structureId]: { published: true } },
          publishingDetail: { published: true },
        },
      },
      eventId: SHOWN_EVENT,
    });
    expect(result.success).toEqual(true);

    const options = { ...everyOption, withRankingProfile: true };
    const { view, wholeShown } = expectNothingOfWithheld(west, [east, ...others], options);

    // the players of the first round are the potential players of the final, as they are read whole
    const pairsOf = (matchUps: any[]) => matchUps.flatMap((matchUp: any) => matchUp.potentialParticipants ?? []);
    expect(pairsOf(view.matchUps).length).toEqual(2);
    expect(pairsOf(view.matchUps)).toEqual(pairsOf(wholeShown));
    const placed = firstRound(west.structureId).flatMap(playersOf);
    const potential = view.participants.filter((p: any) => p.potentialMatchUps.length).map((p: any) => p.participantId);
    expect(placed.length).toEqual(4);
    expect(potential.sort()).toEqual([...placed].sort());

    // where a loser goes is not shown, where a winner goes is
    expect(wholeShown.filter((matchUp: any) => matchUp.loserTo).length).toEqual(2);
    expect(view.matchUps.filter((matchUp: any) => matchUp.loserTo).length).toEqual(0);
    expect(view.matchUps.filter((matchUp: any) => matchUp.winnerTo).length).toEqual(2);
  });
});

describe('participant filters in a published view', () => {
  it('do not read the entries of a draw that is not published', () => {
    // one event of eight players in two draws of four, with different players in each
    mocksEngine.generateTournamentRecord({
      participantsProfile: { participantsCount: 8 },
      drawProfiles: [{ eventId: SHOWN_EVENT, drawId: SHOWN_DRAW, drawSize: 4 }],
      startDate: DAY,
      setState: true,
    });
    const first: string[] = tournamentEngine.getEvent({ eventId: SHOWN_EVENT }).event.entries.map(playerOf);
    const second: string[] = tournamentEngine
      .getParticipants()
      .participants.map(playerOf)
      .filter((participantId: string) => !first.includes(participantId));
    expect(first.length).toEqual(4);
    expect(second.length).toEqual(4);
    let result: any = tournamentEngine.addEventEntries({ eventId: SHOWN_EVENT, participantIds: second });
    expect(result.success).toEqual(true);
    const drawEntries = tournamentEngine
      .getEvent({ eventId: SHOWN_EVENT })
      .event.entries.filter((entry: any) => second.includes(entry.participantId));
    result = tournamentEngine.generateDrawDefinition({ eventId: SHOWN_EVENT, drawId: HELD_DRAW, drawEntries });
    expect(result.success).toEqual(true);
    result = tournamentEngine.addDrawDefinition({ eventId: SHOWN_EVENT, drawDefinition: result.drawDefinition });
    expect(result.success).toEqual(true);

    const filters = [{ drawEntryStatuses: ['DIRECT_ACCEPTANCE'] }, { positionedParticipants: true }];
    result = tournamentEngine.publishEvent({ eventId: SHOWN_EVENT, drawIdsToAdd: [SHOWN_DRAW] });
    expect(result.success).toEqual(true);
    for (const filter of filters) {
      // the control: without the flag the players of both draws are kept
      expect(listedIds(filter)).toEqual([...first, ...second].sort());
      expect(listedIds(filter, true)).toEqual([...first].sort());
      expect(listedIds({ ...filter, eventIds: [SHOWN_EVENT] }, true)).toEqual([...first].sort());
    }
    // nobody is left out of the event's own entries
    expect(listedIds({ eventEntryStatuses: ['DIRECT_ACCEPTANCE'] }, true)).toEqual([...first, ...second].sort());

    // seeding published alone publishes no draw: no draw entry or position is read
    expect(tournamentEngine.unPublishEvent({ eventId: SHOWN_EVENT }).success).toEqual(true);
    expect(tournamentEngine.publishEventSeeding({ eventId: SHOWN_EVENT }).success).toEqual(true);
    for (const filter of filters) {
      expect(listedIds(filter).length).toEqual(8);
      expect(listedIds(filter, true)).toEqual([]);
    }
    expect(listedIds({ eventEntryStatuses: ['DIRECT_ACCEPTANCE'] }, true).length).toEqual(8);
  });

  it('do not read the entries or positions of a stage that is not published', () => {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [
        {
          eventId: SHOWN_EVENT,
          drawId: SHOWN_DRAW,
          drawSize: 16,
          qualifyingProfiles: [{ structureProfiles: [{ qualifyingPositions: 4, drawSize: 8 }] }],
        },
      ],
      completeAllMatchUps: true,
      startDate: DAY,
      setState: true,
    });
    const placedIn = (stage: string): string[] =>
      stageOf(stage).positionAssignments.map(playerOf).filter(Boolean).sort();
    const inMain = placedIn(MAIN);
    const onlyQualifying = placedIn(QUALIFYING).filter((participantId) => !inMain.includes(participantId));
    expect(onlyQualifying.length).toBeGreaterThan(0);

    const result: any = tournamentEngine.publishEvent({
      drawDetails: {
        [SHOWN_DRAW]: { publishingDetail: { published: true }, stageDetails: { [MAIN]: { published: true } } },
      },
      eventId: SHOWN_EVENT,
    });
    expect(result.success).toEqual(true);

    for (const filter of [{ positionedParticipants: true }, { drawEntryStatuses: ['DIRECT_ACCEPTANCE'] }]) {
      // the control: without the flag those who lost in qualifying are kept
      expect(listedIds(filter)).toEqual([...inMain, ...onlyQualifying].sort());
      expect(listedIds(filter, true)).toEqual(inMain);
    }
    expect(listedIds({ positionedParticipants: false }, true).filter((id) => inMain.includes(id))).toEqual([]);
    expect(listedIds({ positionedParticipants: false }, true)).toEqual(expect.arrayContaining(onlyQualifying));
  });
});

const playerOf = ({ participantId }: any): string => participantId;

describe('seeding that is not published', () => {
  const seedingOf = (scaleName: string, scaleValue: number) => ({
    eventType: SINGLES_EVENT,
    scaleDate: '2026-01-01',
    scaleType: SEEDING,
    scaleValue,
    scaleName,
  });
  const scaleOptions = [{}, { withScaleValues: true }, { ...everyOption, withScaleValues: true }];
  const itemTypes = (view: any, participantId: string): string[] =>
    (view.participants.find((p: any) => p.participantId === participantId).timeItems ?? []).map(
      (timeItem: any) => timeItem.itemType,
    );

  it('is not told by the scale items of a participant', () => {
    const { inBoth } = threeEvents();
    const [participantId] = inBoth;
    const scaleItems = [
      seedingOf(HELD_EVENT, 7),
      seedingOf(HELD_DRAW, 5),
      seedingOf(SHOWN_EVENT, 3),
      // a ranking and a rating are not the seeding of an event
      { ...seedingOf('U18', 11), scaleType: RANKING },
      { ...seedingOf('WTN', 9.5), scaleType: RATING },
    ];
    for (const scaleItem of scaleItems) {
      expect(tournamentEngine.setParticipantScaleItem({ participantId, scaleItem }).success).toEqual(true);
    }
    expect(tournamentEngine.publishEvent({ eventId: SHOWN_EVENT }).success).toEqual(true);
    const heldIds = new Set([HELD_EVENT, HELD_DRAW]);
    const seedingTypes = (view: any) => itemTypes(view, participantId).filter((type) => type.includes(SEEDING));
    const named = (scaleName: string) => `SCALE.SEEDING.SINGLES.${scaleName}`;

    for (const options of scaleOptions) {
      // the control: without the flag the participant's scale items name the event and the draw, with the seeds
      const whole = unflagged(options);
      expect(seedingTypes(whole)).toEqual(expect.arrayContaining([named(HELD_EVENT), named(HELD_DRAW)]));
      expect(pathsNaming(whole, heldIds)).toContain('.participants[].timeItems[].itemType');

      // neither event has its seeding published: the seedings of both are withheld, and only they are
      const view = published(options);
      expect(pathsNaming(view, heldIds)).toEqual([]);
      expect(pathsNaming(view, new Set([named(SHOWN_EVENT)]))).toEqual([]);
      expect(itemTypes(view, participantId).filter((type) => !type.includes(SEEDING))).toEqual(
        itemTypes(whole, participantId).filter((type) => !type.includes(SEEDING)),
      );
      expect(seedingTypes(view)).toEqual(
        seedingTypes(whole).filter((type) => ![HELD_EVENT, HELD_DRAW, SHOWN_EVENT].some((id) => type.includes(id))),
      );
      // every other participant is as without the flag
      const others = (result: any) =>
        result.participants.filter((p: any) => p.participantId !== participantId).map((p: any) => p.timeItems);
      expect(others(view)).toEqual(others(whole));

      if ('withScaleValues' in options) {
        const scales = view.participants.find((p: any) => p.participantId === participantId);
        expect(scales.rankings.SINGLES).toEqual([expect.objectContaining({ scaleName: 'U18', scaleValue: 11 })]);
        expect(scales.ratings.SINGLES).toEqual([expect.objectContaining({ scaleName: 'WTN', scaleValue: 9.5 })]);
        const wholeScales = whole.participants.find((p: any) => p.participantId === participantId);
        expect(wholeScales.seedings.SINGLES.map((seeding: any) => seeding.scaleName)).toEqual(
          expect.arrayContaining([HELD_EVENT, HELD_DRAW, SHOWN_EVENT]),
        );
      }
    }

    // published for the event, the seedings of the event and of its draws are returned
    expect(tournamentEngine.publishEventSeeding({ eventId: HELD_EVENT }).success).toEqual(true);
    expect(seedingTypes(published())).toEqual(expect.arrayContaining([named(HELD_EVENT), named(HELD_DRAW)]));
    expect(seedingTypes(published())).not.toContain(named(SHOWN_EVENT));
    const withValues = published({ withScaleValues: true }).participants.find(
      (p: any) => p.participantId === participantId,
    );
    expect(withValues.seedings.SINGLES).toEqual(
      expect.arrayContaining([expect.objectContaining({ scaleName: HELD_EVENT, scaleValue: 7 })]),
    );

    // published for named draws, the seeding is the draw's: the event's own seed value is not shown
    const result: any = tournamentEngine.publishEventSeeding({ eventId: HELD_EVENT, drawIds: [HELD_DRAW] });
    expect(result.success).toEqual(true);
    expect(seedingTypes(published())).toContain(named(HELD_DRAW));
    expect(seedingTypes(published())).not.toContain(named(HELD_EVENT));

    expect(tournamentEngine.unPublishEventSeeding({ eventId: HELD_EVENT }).success).toEqual(true);
    expect(pathsNaming(published({ withScaleValues: true }), heldIds)).toEqual([]);
  });
});

describe('a published structure beside structures that are not', () => {
  it('lists the draw entry of a player placed in it, whichever structure it is', () => {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ eventId: SHOWN_EVENT, drawId: SHOWN_DRAW, drawSize: 8, drawType: COMPASS }],
      completeAllMatchUps: true,
      startDate: DAY,
      setState: true,
    });
    const options = { ...everyOption, withRankingProfile: true };
    const everything = unflagged(options);
    const structures: any[] = drawOf(SHOWN_DRAW).structures;
    expect(structures.length).toBeGreaterThan(2);

    // each structure in turn is the only one published, the first of them (East) included
    for (const structure of structures) {
      const { structureId } = structure;
      const result: any = tournamentEngine.publishEvent({
        drawDetails: {
          [SHOWN_DRAW]: {
            publishingDetail: { published: true },
            structureDetails: { [structureId]: { published: true } },
          },
        },
        removePriorValues: true,
        eventId: SHOWN_EVENT,
      });
      expect(result.success).toEqual(true);
      const others = structures.filter((other) => other !== structure);
      const otherIds = new Set(others.flatMap((other) => [...idsOfStructure(other.structureId, SHOWN_DRAW)]));

      const view = published(options);
      expect(withheldPaths(view, otherIds)).toEqual([]);
      expect(view.derivedDrawInfo[SHOWN_DRAW].orderedStructureIds).toEqual([structureId]);
      expect(view.derivedDrawInfo[SHOWN_DRAW].linksCount).toEqual(0);
      expect(everything.derivedDrawInfo[SHOWN_DRAW].linksCount).toBeGreaterThan(0);

      const placed = structure.positionAssignments.map(playerOf).filter(Boolean);
      expect(placed.length).toBeGreaterThan(0);
      for (const participant of view.participants) {
        const full = everything.participants.find((p: any) => p.participantId === participant.participantId);
        const inStructure = placed.includes(participant.participantId);
        expect(participant.matchUps).toEqual(full.matchUps.filter((m: any) => m.structureId === structureId));
        expect(participant.draws.map((draw: any) => draw.drawId)).toEqual(inStructure ? [SHOWN_DRAW] : []);
        if (!inStructure) continue;
        expect(participant.draws[0].structureParticipation).toEqual(
          full.draws[0].structureParticipation
            .filter((participation: any) => participation.structureId === structureId)
            .map((participation: any) => ({ ...participation, participationOrder: 1 })),
        );
      }
    }
  });

  it('gives a round robin player the finishing range of the groups alone when the playoff is not published', () => {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ eventId: SHOWN_EVENT, drawId: SHOWN_DRAW, drawSize: 8, drawType: ROUND_ROBIN_WITH_PLAYOFF }],
      completeAllMatchUps: true,
      startDate: DAY,
      setState: true,
    });
    const container = stageOf(MAIN);
    const playoffIds = new Set<string>(
      drawOf(SHOWN_DRAW)
        .structures.filter((structure: any) => structure.structureId !== container.structureId)
        .flatMap((structure: any) => [...idsOfStructure(structure.structureId, SHOWN_DRAW)]),
    );
    expect(playoffIds.size).toBeGreaterThan(1);
    const result: any = tournamentEngine.publishEvent({
      drawDetails: {
        [SHOWN_DRAW]: {
          structureDetails: { [container.structureId]: { published: true } },
          publishingDetail: { published: true },
        },
      },
      eventId: SHOWN_EVENT,
    });
    expect(result.success).toEqual(true);

    const options = { ...everyOption, withRankingProfile: true };
    const ranges = (view: any) =>
      Object.fromEntries(
        view.participants
          .filter((p: any) => p.draws.length)
          .map((p: any) => [p.participantId, p.draws[0].finishingPositionRange]),
      );
    // the control: read whole, the range tells who advances to the playoff and who does not
    const wholeRanges: number[][] = Object.values(ranges(unflagged(options)));
    expect(wholeRanges.length).toEqual(8);
    expect(new Set(wholeRanges.map((range) => range.join('-'))).size).toBeGreaterThan(1);
    expect(unflagged(options).derivedDrawInfo[SHOWN_DRAW].linksCount).toBeGreaterThan(0);

    // as in a round robin without a playoff: a place among the groups' winners is all that is known
    const view = published(options);
    expect(withheldPaths(view, playoffIds)).toEqual([]);
    const groupsCount = container.structures.length;
    expect(Object.values(ranges(view))).toEqual(new Array(8).fill([1, groupsCount]));
    expect(view.derivedDrawInfo[SHOWN_DRAW].linksCount).toEqual(0);
    expect(view.matchUps.length).toEqual(12);
  });
});

describe('a tournament with everything published', () => {
  it.each([...optionSets, { ...everyOption, withRankingProfile: true, withScaleValues: true }])(
    'is returned whole with usePublishState, with %o',
    (options) => {
      threeEvents({ completed: false });
      for (const eventId of [SHOWN_EVENT, HELD_EVENT, SOLO_EVENT]) {
        expect(tournamentEngine.publishEvent({ eventId }).success).toEqual(true);
        expect(tournamentEngine.publishEventSeeding({ eventId }).success).toEqual(true);
      }
      expect(published(options)).toEqual(unflagged(options));
    },
  );
});

describe('the next round of a round robin matchUp', () => {
  const nextOptions = [
    { withMatchUps: true, withPotentialMatchUps: true },
    { withMatchUps: true, scheduleAnalysis: true },
  ];

  it.each(nextOptions)('is given without the time, court or venue of an embargoed round, with %o', (options) => {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ eventId: SHOWN_EVENT, drawId: SHOWN_DRAW, drawSize: 4, drawType: ROUND_ROBIN }],
      venueProfiles: [{ courtsCount: 2 }],
      startDate: DAY,
      setState: true,
    });
    const [{ courtId, venueId }] = tournamentEngine.getVenuesAndCourts().courts;
    for (const { matchUpId, roundNumber } of matchUpsOf({ drawIds: [SHOWN_DRAW] })) {
      if (roundNumber > 2) continue;
      const schedule = { scheduledDate: DAY, scheduledTime: roundNumber === 1 ? '09:00' : '16:00', courtId, venueId };
      const result = tournamentEngine.addMatchUpScheduleItems({ drawId: SHOWN_DRAW, matchUpId, schedule });
      expect(result.success).toEqual(true);
    }
    const [container] = drawOf(SHOWN_DRAW).structures;
    const publish = (embargo: string) =>
      tournamentEngine.publishEvent({
        drawDetails: {
          [SHOWN_DRAW]: {
            publishingDetail: { published: true },
            structureDetails: {
              [container.structureId]: { published: true, scheduledRounds: { 2: { published: true, embargo } } },
            },
          },
        },
        removePriorValues: true,
        eventId: SHOWN_EVENT,
      });
    const nextSchedules = (matchUps: any[]) =>
      matchUps
        .filter((matchUp: any) => matchUp.roundNumber === 1)
        .flatMap((matchUp: any) => matchUp.sidesTo.map((sideTo: any) => sideTo.schedule));

    expect(publish(FUTURE).success).toEqual(true);
    // the control: read whole, a first round matchUp says when and where each side plays next
    const whole = unflagged(options);
    expect(nextSchedules(whole.matchUps).length).toEqual(4);
    for (const schedule of nextSchedules(whole.matchUps)) {
      expect(schedule).toEqual(expect.objectContaining({ scheduledTime: '16:00', courtId, venueId }));
    }

    const view = published(options);
    const secondRound = view.matchUps.filter((matchUp: any) => matchUp.roundNumber === 2);
    expect(secondRound.map((matchUp: any) => matchUp.schedule)).toEqual([
      { scheduledDate: DAY },
      { scheduledDate: DAY },
    ]);
    // the next round is named with what its own matchUps show of their schedule: the date
    for (const matchUps of [view.matchUps, Object.values(view.mappedMatchUps)]) {
      expect(nextSchedules(matchUps)).toEqual(new Array(4).fill({ scheduledDate: DAY }));
    }
    expect(JSON.stringify(view)).not.toContain('16:00');
    // the first round is not embargoed
    const firstRound = view.matchUps.filter((matchUp: any) => matchUp.roundNumber === 1);
    expect(firstRound.every((matchUp: any) => matchUp.schedule.scheduledTime === '09:00')).toEqual(true);

    // once the embargo has lifted the next round is given as it is without the flag
    expect(publish(PAST).success).toEqual(true);
    expect(published(options).matchUps).toEqual(unflagged(options).matchUps);
    expect(nextSchedules(published(options).matchUps)[0].scheduledTime).toEqual('16:00');
  });

  it('is not named for the last round an ad hoc round limit shows', () => {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [
        { eventId: SHOWN_EVENT, drawId: SHOWN_DRAW, drawType: AD_HOC, drawSize: 8, roundsCount: 3, automated: true },
      ],
      startDate: DAY,
      setState: true,
    });
    const structureId = drawOf(SHOWN_DRAW).structures[0].structureId;
    const publish = (roundLimit?: number) =>
      tournamentEngine.publishEvent({
        drawDetails: { [SHOWN_DRAW]: { structureDetails: { [structureId]: { published: true, roundLimit } } } },
        removePriorValues: true,
        eventId: SHOWN_EVENT,
      });
    const options = { withMatchUps: true, withPotentialMatchUps: true };
    const roundsWithNext = (view: any) =>
      unique(view.matchUps.filter((matchUp: any) => 'sidesTo' in matchUp).map((matchUp: any) => matchUp.roundNumber));

    // the control: whole, every round but the last has a next round
    expect(publish().success).toEqual(true);
    expect(roundsWithNext(unflagged(options))).toEqual([1, 2]);
    expect(roundsWithNext(published(options))).toEqual([1, 2]);

    // with the third round withheld, the second is the last: it has no next round, as in a draw of two rounds
    expect(publish(2).success).toEqual(true);
    const view = published(options);
    expect(unique(view.matchUps.map((matchUp: any) => matchUp.roundNumber))).toEqual([1, 2]);
    expect(roundsWithNext(view)).toEqual([1]);
  });
});

const unique = (values: number[]) => [...new Set(values)].sort((a, b) => a - b);

describe('entries of players who are not placed', () => {
  it('are read by a filter whether or not a structure of the draw is withheld', () => {
    mocksEngine.generateTournamentRecord({
      participantsProfile: { participantsCount: 10 },
      drawProfiles: [
        { eventId: SHOWN_EVENT, drawId: SHOWN_DRAW, drawSize: 8, drawType: FIRST_MATCH_LOSER_CONSOLATION },
      ],
      startDate: DAY,
      setState: true,
    });
    const entered: string[] = tournamentEngine.getEvent({ eventId: SHOWN_EVENT }).event.entries.map(playerOf);
    const participantIds: string[] = tournamentEngine
      .getParticipants()
      .participants.map(playerOf)
      .filter((participantId: string) => !entered.includes(participantId));
    const entry = { eventId: SHOWN_EVENT, participantIds, entryStatus: 'ALTERNATE' };
    expect(participantIds.length).toEqual(2);
    expect(tournamentEngine.addEventEntries(entry).success).toEqual(true);
    expect(tournamentEngine.addDrawEntries({ ...entry, drawId: SHOWN_DRAW }).success).toEqual(true);
    const alternates = { drawEntryStatuses: ['ALTERNATE'] };
    const whole = listedIds(alternates);
    expect(whole.length).toEqual(2);

    expect(tournamentEngine.publishEvent({ eventId: SHOWN_EVENT }).success).toEqual(true);
    expect(listedIds(alternates, true)).toEqual(whole);

    const result: any = tournamentEngine.publishEvent({
      drawDetails: {
        [SHOWN_DRAW]: { publishingDetail: { published: true }, stageDetails: { [MAIN]: { published: true } } },
      },
      removePriorValues: true,
      eventId: SHOWN_EVENT,
    });
    expect(result.success).toEqual(true);
    // an alternate is placed in no structure, so the entry tells nothing of the consolation
    expect(listedIds(alternates, true)).toEqual(whole);
  });
});

describe('published seeding of a stage that is not published', () => {
  it('is listed on the event entry of a player seeded in that stage', () => {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [
        {
          qualifyingProfiles: [{ structureProfiles: [{ qualifyingPositions: 4, drawSize: 8, seedsCount: 2 }] }],
          eventId: SHOWN_EVENT,
          drawId: SHOWN_DRAW,
          seedsCount: 2,
          drawSize: 16,
        },
      ],
      startDate: DAY,
      setState: true,
    });
    const { structureId, positionAssignments } = stageOf(QUALIFYING);
    const assignments = positionAssignments
      .filter(playerOf)
      .slice(0, 2)
      .map(({ participantId }: any, i: number) => ({ seedNumber: i + 1, seedValue: i + 1, participantId }));
    let result: any = tournamentEngine.assignSeedPositions({ drawId: SHOWN_DRAW, structureId, assignments });
    expect(result.success).toEqual(true);
    const qualifying = stageOf(QUALIFYING);
    const seeded: string[] = qualifying.seedAssignments.map(playerOf).filter(Boolean).sort();
    expect(seeded.length).toEqual(2);
    result = tournamentEngine.publishEvent({
      drawDetails: {
        [SHOWN_DRAW]: { publishingDetail: { published: true }, stageDetails: { [MAIN]: { published: true } } },
      },
      eventId: SHOWN_EVENT,
    });
    expect(result.success).toEqual(true);
    const qualifyingSeeds = (view: any): string[] =>
      view.participants
        .filter((p: any) => p.events.some((event: any) => event.seedAssignments?.[QUALIFYING]))
        .map(playerOf)
        .sort();

    // seeding is not published: no seed of either stage is listed
    expect(qualifyingSeeds(published())).toEqual([]);

    // Seeding is published for the event, the qualifying stage is not. As built, the event entry of a player seeded
    // in qualifying carries that seed, which tells that the player is in the stage; nothing else of the stage is told.
    expect(tournamentEngine.publishEventSeeding({ eventId: SHOWN_EVENT }).success).toEqual(true);
    const view = published();
    expect(qualifyingSeeds(view)).toEqual(seeded);
    expect(withheldPaths(view, idsOfStructure(qualifying.structureId, SHOWN_DRAW))).toEqual([]);
    expect(view.derivedDrawInfo[SHOWN_DRAW].qualifyingSeedAssignments).toBeUndefined();
    for (const participant of view.participants.filter((p: any) => seeded.includes(p.participantId))) {
      expect(participant.draws).toEqual([]);
      expect(participant.matchUps).toEqual([]);
    }
  });
});
