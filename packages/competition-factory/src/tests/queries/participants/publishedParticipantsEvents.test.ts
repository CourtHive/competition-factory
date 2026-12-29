import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { describe, expect, it } from 'vitest';

// constants
import { AD_HOC, COMPASS, MAIN, QUALIFYING, ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { TEAM_EVENT } from '@Constants/eventConstants';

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
  everyOption,
];

const copy = <T>(value: T): T => structuredClone(value);
const copyOfRecord = () => makeDeepCopy(tournamentEngine.getTournament().tournamentRecord, false, true);

// a generated id, or two of them naming a schedule conflict
const ID_KEY = /^[0-9a-f-]{36}(\|[0-9a-f-]{36})?$/;

/**
 * What a published view may still name of what is not published, as `getEventData({ usePublishState: true })` does:
 * the publish state of a published event lists its draws, and a published matchUp says where its winner and loser go.
 */
const publishedContext = (path: string) =>
  path.startsWith('.eventsPublishStatuses.') || /\.(winnerTo|loserTo)\.|\.(winner|loser)MatchUpId$/.test(path);
const withheldPaths = (value: unknown, ids: Set<string>) =>
  pathsNaming(value, ids).filter((path) => !publishedContext(path));

/** where in a result any of the ids is found, as a key or as a value: each path once, without positions or ids */
function pathsNaming(value: unknown, ids: Set<string>, path = '', found = new Set<string>()): string[] {
  if (typeof value === 'string') {
    if (ids.has(value)) found.add(path);
  } else if (Array.isArray(value)) {
    value.forEach((item) => pathsNaming(item, ids, `${path}[]`, found));
  } else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (ids.has(key)) found.add(`${path}.{id}`);
      pathsNaming(item, ids, `${path}.${ids.has(key) || ID_KEY.test(key) ? '{id}' : key}`, found);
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
    const ids = (participantFilters: any, usePublishState?: boolean): string[] =>
      tournamentEngine
        .getParticipants({ participantFilters, usePublishState })
        .participants.map((p: any) => p.participantId)
        .sort();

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
    drawIds.delete(HELD_DRAW);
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

    // none of its draws is published: no draw entry, matchUp, opponent, schedule item or statistic is read from them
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
