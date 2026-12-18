// constants and types
import type { MatchUpStatusUnion } from '@Types/tournamentTypes';
import {
  AWAITING_RESULT,
  BYE,
  INCOMPLETE,
  IN_PROGRESS,
  SUSPENDED,
  TO_BE_PLAYED,
} from '@Constants/matchUpStatusConstants';
import type {
  AccountCause,
  AccountEvent,
  AccountPlace,
  CauseRule,
  GroupState,
  MatchUpState,
  OutcomeAccount,
  OutcomeSnapshot,
  ResultState,
  SeatState,
} from './outcomeAccountTypes';

type AccountRequest = OutcomeAccount['request'];
type AccountArgs = { before: OutcomeSnapshot; after: OutcomeSnapshot; request: AccountRequest };
type Pending = AccountEvent extends infer E ? (E extends AccountEvent ? Omit<E, 'id' | 'cause'> : never) : never;
type SeatChange = { now: MatchUpState; was: MatchUpState; sideNumber: number };
type Link = 'winner' | 'loser';

/** everything the passes share: the two readings, the events so far, and where each kind of event can be found */
type Build = AccountArgs & {
  add: (event: Pending, cause?: AccountCause) => number;
  /** the matchUps that feed each matchUp, by either link */
  feeders: Map<string, MatchUpState[]>;
  /** event ids, by matchUpId, or by matchUpId and participantId, or by matchUpId and sideNumber */
  resultEvent: Map<string, number>;
  seatEvent: Map<string, { id: number; rule: CauseRule }>;
  byeEvent: Map<string, number>;
  removed: Map<string, number>;
  placed: Map<string, number>;
  events: AccountEvent[];
  /** the call's own matchUp first, the dual its line belongs to next, then the rest as stored */
  ids: string[];
};

const UNKNOWN: AccountCause = { kind: 'unknown' };
const UNDERWAY: (MatchUpStatusUnion | undefined)[] = [IN_PROGRESS, SUSPENDED, AWAITING_RESULT, INCOMPLETE];

const placeOf = (matchUp: MatchUpState): AccountPlace => ({
  matchUpId: matchUp.matchUpId,
  structureId: matchUp.structureId,
  ...(matchUp.structureName ? { structureName: matchUp.structureName } : {}),
  ...(matchUp.stage ? { stage: matchUp.stage } : {}),
  ...(matchUp.roundNumber ? { roundNumber: matchUp.roundNumber } : {}),
  ...(matchUp.roundPosition ? { roundPosition: matchUp.roundPosition } : {}),
  ...(matchUp.roundName ? { roundName: matchUp.roundName } : {}),
  ...(matchUp.dualMatchUpId ? { dualMatchUpId: matchUp.dualMatchUpId } : {}),
  ...(matchUp.collectionId ? { collectionId: matchUp.collectionId } : {}),
  ...(matchUp.collectionName ? { collectionName: matchUp.collectionName } : {}),
  ...(matchUp.collectionPosition ? { collectionPosition: matchUp.collectionPosition } : {}),
});

const resultOf = (matchUp: MatchUpState): ResultState => ({
  ...(matchUp.matchUpStatus ? { matchUpStatus: matchUp.matchUpStatus } : {}),
  ...(matchUp.winningSide ? { winningSide: matchUp.winningSide } : {}),
  ...(matchUp.score ? { score: matchUp.score } : {}),
  ...(matchUp.scoreSide2 ? { scoreSide2: matchUp.scoreSide2 } : {}),
});

// a BYE is a seat's state, told by its own event; it is not a result
const unplayed = (status?: MatchUpStatusUnion) => !status || status === TO_BE_PLAYED || status === BYE;
/** 0 nothing entered, 1 under way with no winner, 2 a result */
function standingOf(result: ResultState): 0 | 1 | 2 {
  if (result.winningSide) return 2;
  if (unplayed(result.matchUpStatus)) return result.score ? 1 : 0;
  return UNDERWAY.includes(result.matchUpStatus) ? 1 : 2;
}
const sameResult = (a: ResultState, b: ResultState) =>
  (unplayed(a.matchUpStatus) && unplayed(b.matchUpStatus) ? true : a.matchUpStatus === b.matchUpStatus) &&
  a.winningSide === b.winningSide &&
  a.score === b.score;
const sameList = (a?: string[], b?: string[]) => (a ?? []).join('|') === (b ?? []).join('|');
const seat = (matchUp: MatchUpState, sideNumber: number): SeatState =>
  matchUp.sides.find((side) => side.sideNumber === sideNumber) ?? { sideNumber };
const sits = (matchUp: MatchUpState | undefined, participantId: string) =>
  !!matchUp?.sides.some((side) => side.participantId === participantId);
const pair = (matchUpId: string, other: string | number) => matchUpId + '|' + other;
const followed = (eventId: number, rule: CauseRule): AccountCause => ({ kind: 'event', eventId, rule });

/**
 * What one call changed, as events with causes. It compares two readings of the stored draw, so it reports what the
 * record holds whichever writer wrote it; it does not judge whether that is right.
 */
export function outcomeAccount({ before, after, request }: AccountArgs): OutcomeAccount {
  const events: AccountEvent[] = [];
  const requested = after.matchUps[request.matchUpId] ?? before.matchUps[request.matchUpId];
  const first = [request.matchUpId, requested?.dualMatchUpId].filter(
    (id): id is string => !!id && !!after.matchUps[id],
  );
  const feeders = new Map<string, MatchUpState[]>();
  for (const matchUp of Object.values(after.matchUps)) {
    for (const target of new Set([matchUp.winnerMatchUpId, matchUp.loserMatchUpId])) {
      if (target) feeders.set(target, [...(feeders.get(target) ?? []), matchUp]);
    }
  }
  const build: Build = {
    add: (event, cause = UNKNOWN) => {
      events.push({ ...event, id: events.length + 1, cause } as AccountEvent);
      return events.length;
    },
    ids: [...first, ...Object.keys(after.matchUps).filter((id) => !first.includes(id))],
    resultEvent: new Map(),
    seatEvent: new Map(),
    byeEvent: new Map(),
    removed: new Map(),
    placed: new Map(),
    feeders,
    request,
    events,
    before,
    after,
  };

  resultEvents(build, requested);
  const seatChanges = seatChangesOf(build);
  seatEvents(build, seatChanges);
  for (const event of events) if (event.cause.kind === 'unknown') event.cause = seatCause(event, build);
  lineUpEvents(build, seatChanges);
  groupEvents(build);

  if (!events.length) build.add({ type: 'nothingChanged' }, { kind: 'request' });
  return { version: 1, request, events: causesFirst(events) };
}

/** RESULTS: the call's own matchUp first, the dual its line decides next, then what followed elsewhere */
function resultEvents(build: Build, requested?: MatchUpState) {
  const { before, after, request, resultEvent, feeders } = build;
  for (const matchUpId of build.ids) {
    const was = before.matchUps[matchUpId];
    const now = after.matchUps[matchUpId];
    if (!was || !now) continue;
    const previous = resultOf(was);
    const result = resultOf(now);
    if (sameResult(previous, result)) continue;

    let cause = UNKNOWN;
    const requestEvent = resultEvent.get(request.matchUpId);
    if (matchUpId === request.matchUpId) cause = { kind: 'request' };
    else if (requested?.dualMatchUpId === matchUpId || now.dualMatchUpId === request.matchUpId) {
      cause = requestEvent ? followed(requestEvent, 'line') : { kind: 'request' };
    } else {
      const source = (feeders.get(matchUpId) ?? []).find((feeder) => resultEvent.has(feeder.matchUpId));
      if (source) cause = followed(resultEvent.get(source.matchUpId) as number, 'exit');
    }
    resultEvent.set(matchUpId, build.add(resultEventOf(now, previous, result), cause));
  }
}

function resultEventOf(now: MatchUpState, previous: ResultState, result: ResultState): Pending {
  const place = placeOf(now);
  const winnerId = result.winningSide ? seat(now, result.winningSide).participantId : undefined;
  const loserId = result.winningSide ? seat(now, 3 - result.winningSide).participantId : undefined;
  const decided = { ...(winnerId ? { winnerId } : {}), ...(loserId ? { loserId } : {}) };
  const [stood, stands] = [standingOf(previous), standingOf(result)];
  if (stands === 0) return { type: 'resultCleared', place, previous };
  if (stands === 1 && stood < 2) return { type: 'scoreUpdated', place, result };
  if (stood < 2) return { type: 'resultEntered', place, result, ...decided };
  // the seats are read as they are now: a participant who has since left their seat is not named
  const previousWinnerId = previous.winningSide ? seat(now, previous.winningSide).participantId : undefined;
  return {
    type: 'resultChanged',
    ...(previousWinnerId ? { previousWinnerId } : {}),
    ...decided,
    previous,
    result,
    place,
  };
}

/** a line's sides are its dual's players, told by the dual's line-ups: only the seats of whole matchUps are compared */
function seatChangesOf({ before, after, ids }: Build): SeatChange[] {
  const seatChanges: SeatChange[] = [];
  for (const matchUpId of ids) {
    const was = before.matchUps[matchUpId];
    const now = after.matchUps[matchUpId];
    if (!was || !now || now.dualMatchUpId) continue;
    for (const sideNumber of [1, 2]) seatChanges.push({ now, was, sideNumber });
  }
  return seatChanges;
}

/** SEATS: who left, who arrived and by which link, and where a BYE came or went */
function seatEvents(build: Build, seatChanges: SeatChange[]) {
  const { before, feeders, placed, removed, seatEvent, byeEvent } = build;
  // departures first: an arrival is often explained by the same result that explains a departure
  for (const { now, was, sideNumber } of seatChanges) {
    const left = seat(was, sideNumber).participantId;
    if (!left || left === seat(now, sideNumber).participantId) continue;
    const id = build.add({ type: 'participantRemoved', place: placeOf(now), sideNumber, participantId: left });
    removed.set(pair(now.matchUpId, left), id);
    seatEvent.set(pair(now.matchUpId, sideNumber), { id, rule: 'withdrawal' });
  }
  for (const { now, was, sideNumber } of seatChanges) {
    const arrived = seat(now, sideNumber).participantId;
    if (!arrived || arrived === seat(was, sideNumber).participantId) continue;
    const source = (feeders.get(now.matchUpId) ?? []).find(
      (feeder) => sits(feeder, arrived) || sits(before.matchUps[feeder.matchUpId], arrived),
    );
    const link = source ? linkOf(source, now.matchUpId, arrived) : undefined;
    const id = build.add({
      type: 'participantPlaced',
      participantId: arrived,
      place: placeOf(now),
      sideNumber,
      ...(source ? { from: placeOf(source) } : {}),
      ...(link ? { link } : {}),
    });
    placed.set(pair(now.matchUpId, arrived), id);
    seatEvent.set(pair(now.matchUpId, sideNumber), { id, rule: link === 'loser' ? 'loser-link' : 'winner-link' });
  }
  for (const { now, was, sideNumber } of seatChanges) {
    const isBye = !!seat(now, sideNumber).bye;
    if (isBye === !!seat(was, sideNumber).bye) continue;
    const id = build.add({ type: isBye ? 'byePlaced' : 'byeRemoved', place: placeOf(now), sideNumber });
    if (isBye && !byeEvent.has(now.matchUpId)) byeEvent.set(now.matchUpId, id);
    seatEvent.set(pair(now.matchUpId, sideNumber), { id, rule: 'bye' });
  }
}

function linkOf(source: MatchUpState, targetId: string, participantId?: string): Link {
  if (source.winnerMatchUpId === targetId && source.loserMatchUpId !== targetId) return 'winner';
  if (source.loserMatchUpId === targetId && source.winnerMatchUpId !== targetId) return 'loser';
  // both links lead here (a final and its decider): the winner is the one on the winning side
  const winner = source.winningSide ? seat(source, source.winningSide).participantId : undefined;
  return winner && winner === participantId ? 'winner' : 'loser';
}

/** the cause of a seat event, once every result and every seat event has its id */
function seatCause(event: AccountEvent, build: Build): AccountCause {
  const { feeders, resultEvent, placed, removed, byeEvent, before } = build;
  if (event.type !== 'participantPlaced' && event.type !== 'participantRemoved') {
    if (event.type !== 'byePlaced' && event.type !== 'byeRemoved') return event.cause;
    const sources = feeders.get(event.place.matchUpId) ?? [];
    const decided = sources.find((feeder) => resultEvent.has(feeder.matchUpId));
    if (decided) {
      if (event.type === 'byeRemoved') return followed(resultEvent.get(decided.matchUpId) as number, 'withdrawal');
      event.link = linkOf(decided, event.place.matchUpId);
      event.from = placeOf(decided);
      return followed(resultEvent.get(decided.matchUpId) as number, 'exit');
    }
    // a matchUp left with nothing but BYEs sends a BYE on
    const passed = event.type === 'byePlaced' && sources.find((feeder) => byeEvent.has(feeder.matchUpId));
    return passed ? followed(byeEvent.get(passed.matchUpId) as number, 'bye') : UNKNOWN;
  }

  const { participantId } = event;
  const source = (feeders.get(event.place.matchUpId) ?? []).find(
    (feeder) => sits(feeder, participantId) || sits(before.matchUps[feeder.matchUpId], participantId),
  );
  if (!source) return UNKNOWN;
  const result = resultEvent.get(source.matchUpId);
  if (event.type === 'participantRemoved') {
    const left = result ?? removed.get(pair(source.matchUpId, participantId));
    return left ? followed(left, 'withdrawal') : UNKNOWN;
  }
  if (result) return followed(result, event.link === 'loser' ? 'loser-link' : 'winner-link');
  // no result in the source: the participant went on through a BYE, one they just met or one just placed beside them
  const through = placed.get(pair(source.matchUpId, participantId)) ?? byeEvent.get(source.matchUpId);
  return through ? followed(through, 'bye') : UNKNOWN;
}

/** LINE-UPS, read from the stored side: where they stand, whose they are, and who is seated there */
function lineUpEvents(build: Build, seatChanges: SeatChange[]) {
  const { before, after, seatEvent, resultEvent } = build;
  for (const { now, was, sideNumber } of seatChanges) {
    const held = seat(was, sideNumber).lineUp;
    const holds = seat(now, sideNumber).lineUp;
    if (sameList(held, holds)) continue;
    const seatedTeamId = seat(now, sideNumber).participantId;
    const seated = seatedTeamId ? { seatedTeamId } : {};
    const because = seatEvent.get(pair(now.matchUpId, sideNumber));
    const scored = resultEvent.get(now.matchUpId);
    let cause = UNKNOWN;
    if (because) cause = followed(because.id, because.rule);
    else if (scored) cause = followed(scored, 'line');
    const lineUpTeamId = teamOfAll(holds?.length ? holds : (held ?? []), holds?.length ? after.teamOf : before.teamOf);
    const whose = lineUpTeamId ? { lineUpTeamId } : {};
    const place = placeOf(now);
    if (holds?.length) {
      build.add({ type: 'lineUpPlaced', place, sideNumber, participantIds: holds, ...whose, ...seated }, cause);
    } else {
      build.add({ type: 'lineUpRemoved', place, sideNumber, ...whose, ...seated }, cause);
    }
  }
}

function teamOfAll(participantIds: string[], teamOf: Record<string, string>): string | undefined {
  const teams = new Set(participantIds.map((participantId) => teamOf[participantId] ?? ''));
  const [only] = [...teams];
  return teams.size === 1 && only ? only : undefined;
}

/** GROUPS: a round robin group that completed, reopened, or finished in another order */
function groupEvents(build: Build) {
  const order = (group?: GroupState) =>
    (group?.standing ?? []).map(({ participantId, order }) => order + ':' + participantId).join('|');
  for (const [structureId, now] of Object.entries(build.after.groups)) {
    const was = build.before.groups[structureId];
    let type: 'groupCompleted' | 'groupReopened' | 'groupOrderChanged' | undefined;
    if (now.complete && !was?.complete) type = 'groupCompleted';
    else if (!now.complete && was?.complete) type = 'groupReopened';
    else if (now.complete && order(now) !== order(was)) type = 'groupOrderChanged';
    if (!type) continue;
    const source = build.events.find(
      (event) =>
        'place' in event && event.place.structureId === structureId && build.resultEvent.has(event.place.matchUpId),
    );
    const named = now.structureName ? { structureName: now.structureName } : {};
    build.add({ type, structureId, ...named, standing: now.standing }, source ? followed(source.id, 'group') : UNKNOWN);
  }
}

/** every event after the one that caused it, otherwise in the order found; ids follow the new order */
function causesFirst(events: AccountEvent[]): AccountEvent[] {
  const ordered: AccountEvent[] = [];
  const told = new Set<number>();
  let waiting = events;
  while (waiting.length) {
    const ready = waiting.filter((event) => event.cause.kind !== 'event' || told.has(event.cause.eventId));
    // a cause that is not among the events cannot hold the rest back
    const next = ready.length ? ready : waiting;
    for (const event of next) {
      ordered.push(event);
      told.add(event.id);
    }
    waiting = waiting.filter((event) => !told.has(event.id));
  }
  const renumbered = new Map(ordered.map((event, index) => [event.id, index + 1]));
  return ordered.map((event) => ({
    ...event,
    id: renumbered.get(event.id) as number,
    cause:
      event.cause.kind === 'event'
        ? { ...event.cause, eventId: renumbered.get(event.cause.eventId) as number }
        : event.cause,
  }));
}
