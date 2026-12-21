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
  ...(matchUp.winningSide && seat(matchUp, matchUp.winningSide).qualifier ? { winnerIsQualifier: true } : {}),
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
const linkRule = (link?: Link): CauseRule => (link === 'loser' ? 'loser-link' : 'winner-link');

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
    resultEvent.set(matchUpId, build.add(resultEventOf(was, now, previous, result), cause));
  }
}

function resultEventOf(was: MatchUpState, now: MatchUpState, previous: ResultState, result: ResultState): Pending {
  const place = placeOf(now);
  const winnerId = result.winningSide ? seat(now, result.winningSide).participantId : undefined;
  const loserId = result.winningSide ? seat(now, 3 - result.winningSide).participantId : undefined;
  const decided = { ...(winnerId ? { winnerId } : {}), ...(loserId ? { loserId } : {}) };
  const [stood, stands] = [standingOf(previous), standingOf(result)];
  if (stands === 0) return { type: 'resultCleared', place, previous };
  if (stands === 1 && stood < 2) return { type: 'scoreUpdated', place, result };
  if (stood < 2) return { type: 'resultEntered', place, result, ...decided };
  // A correction can replace the occupant of the very side that previously won.
  const previousWinnerId = previous.winningSide ? seat(was, previous.winningSide).participantId : undefined;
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

/** SEATS: who changed sides, who left, who arrived and by which link, and where a BYE came or went */
function seatEvents(build: Build, seatChanges: SeatChange[]) {
  const { placed, removed, seatEvent, byeEvent } = build;
  // a participant still in the matchUp on its other side neither left nor arrived
  const moved = new Set<string>();
  for (const { now, was, sideNumber } of seatChanges) {
    const participantId = seat(now, sideNumber).participantId;
    if (!participantId || participantId === seat(was, sideNumber).participantId) continue;
    if (participantId !== seat(was, 3 - sideNumber).participantId) continue;
    moved.add(pair(now.matchUpId, participantId));
    const fromSideNumber = 3 - sideNumber;
    const id = build.add({
      type: 'participantMovedSide',
      place: placeOf(now),
      participantId,
      fromSideNumber,
      sideNumber,
    });
    seatEvent.set(pair(now.matchUpId, sideNumber), { id, rule: 'reseat' });
    if (!seat(now, fromSideNumber).participantId)
      seatEvent.set(pair(now.matchUpId, fromSideNumber), { id, rule: 'reseat' });
  }
  // departures first: an arrival is often explained by the same result that explains a departure
  for (const { now, was, sideNumber } of seatChanges) {
    const left = seat(was, sideNumber).participantId;
    if (!left || left === seat(now, sideNumber).participantId || moved.has(pair(now.matchUpId, left))) continue;
    const id = build.add({ type: 'participantRemoved', place: placeOf(now), sideNumber, participantId: left });
    removed.set(pair(now.matchUpId, left), id);
    seatEvent.set(pair(now.matchUpId, sideNumber), { id, rule: 'withdrawal' });
  }
  for (const { now, was, sideNumber } of seatChanges) {
    const arrived = seat(now, sideNumber).participantId;
    if (!arrived || arrived === seat(was, sideNumber).participantId) continue;
    if (moved.has(pair(now.matchUpId, arrived))) continue;
    const taken = sourceOf(build, now.matchUpId, arrived, 'after');
    const id = build.add({
      type: 'participantPlaced',
      participantId: arrived,
      place: placeOf(now),
      sideNumber,
      ...(taken ? { from: placeOf(taken.source), link: taken.link } : {}),
    });
    placed.set(pair(now.matchUpId, arrived), id);
    seatEvent.set(pair(now.matchUpId, sideNumber), { id, rule: linkRule(taken?.link) });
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

/** the link a participant of this matchUp takes to the target, as the matchUp stands: by its result, or through a BYE */
function linkTaken(feeder: MatchUpState | undefined, targetId: string, participantId: string): Link | undefined {
  const side = feeder?.sides.find((candidate) => candidate.participantId === participantId);
  if (!feeder || !side) return undefined;
  if (feeder.winningSide) {
    const won = feeder.winningSide === side.sideNumber;
    if (won && feeder.winnerMatchUpId === targetId) return 'winner';
    return !won && feeder.loserMatchUpId === targetId ? 'loser' : undefined;
  }
  return seat(feeder, 3 - side.sideNumber).bye && feeder.winnerMatchUpId === targetId ? 'winner' : undefined;
}

/**
 * The matchUp a participant came from (read after the call) or went back to (read before it). A feeder is named only
 * when the participant took its link to the target; failing that, when it is the only feeder they sit in.
 */
function sourceOf(build: Build, targetId: string, participantId: string, reading: 'before' | 'after') {
  const feeders = build.feeders.get(targetId) ?? [];
  for (const source of feeders) {
    const read = reading === 'after' ? source : build.before.matchUps[source.matchUpId];
    const link = linkTaken(read, targetId, participantId);
    if (link) return { source, link };
  }
  const sitting = feeders.filter(
    (feeder) => sits(feeder, participantId) || sits(build.before.matchUps[feeder.matchUpId], participantId),
  );
  if (sitting.length !== 1) return undefined;
  return { source: sitting[0], link: linkOf(sitting[0], targetId, participantId) };
}

/** any seat event of a matchUp, for causes that follow a seat and not a result */
const seatEventIn = ({ seatEvent }: Build, matchUpId: string) =>
  (seatEvent.get(pair(matchUpId, 1)) ?? seatEvent.get(pair(matchUpId, 2)))?.id;

/** the cause of a seat event, once every result and every seat event has its id */
function seatCause(event: AccountEvent, build: Build): AccountCause {
  if (event.type === 'byePlaced' || event.type === 'byeRemoved') return byeCause(event, build);
  if (event.type === 'participantMovedSide') return movedCause(event, build);
  if (event.type !== 'participantPlaced' && event.type !== 'participantRemoved') return event.cause;

  const { resultEvent, placed, removed, byeEvent } = build;
  const { participantId } = event;
  const reading = event.type === 'participantPlaced' ? 'after' : 'before';
  const source = sourceOf(build, event.place.matchUpId, participantId, reading)?.source;
  if (!source) return UNKNOWN;
  const result = resultEvent.get(source.matchUpId);
  if (event.type === 'participantRemoved') {
    const left = result ?? removed.get(pair(source.matchUpId, participantId)) ?? seatEventIn(build, source.matchUpId);
    return left ? followed(left, 'withdrawal') : UNKNOWN;
  }
  if (result) return followed(result, linkRule(event.link));
  // no result in the source: the participant went on through a BYE, one they just met or one just placed beside them
  const through = placed.get(pair(source.matchUpId, participantId)) ?? byeEvent.get(source.matchUpId);
  return through ? followed(through, 'bye') : UNKNOWN;
}

function byeCause(event: Extract<AccountEvent, { type: 'byePlaced' | 'byeRemoved' }>, build: Build): AccountCause {
  const { feeders, resultEvent, byeEvent } = build;
  const sources = feeders.get(event.place.matchUpId) ?? [];
  const decided = sources.find((feeder) => resultEvent.has(feeder.matchUpId));
  if (decided && event.type === 'byeRemoved')
    return followed(resultEvent.get(decided.matchUpId) as number, 'withdrawal');
  if (decided && event.type === 'byePlaced') {
    event.link = linkOf(decided, event.place.matchUpId);
    event.from = placeOf(decided);
    return followed(resultEvent.get(decided.matchUpId) as number, 'exit');
  }
  if (event.type === 'byePlaced') {
    // a matchUp left with nothing but BYEs sends a BYE on
    const passed = sources.find((feeder) => byeEvent.has(feeder.matchUpId));
    return passed ? followed(byeEvent.get(passed.matchUpId) as number, 'bye') : UNKNOWN;
  }
  // a BYE goes when the seat it came through changes
  const changed = sources.map((feeder) => seatEventIn(build, feeder.matchUpId)).find(Boolean);
  return changed ? followed(changed, 'withdrawal') : UNKNOWN;
}

/** a participant changes sides when another seat of the matchUp, or a matchUp feeding it, changed */
function movedCause(event: Extract<AccountEvent, { type: 'participantMovedSide' }>, build: Build): AccountCause {
  const beside = build.events.find(
    (other) =>
      other.id !== event.id &&
      'place' in other &&
      other.place.matchUpId === event.place.matchUpId &&
      ['participantPlaced', 'participantRemoved', 'byePlaced', 'byeRemoved'].includes(other.type),
  );
  if (beside) return followed(beside.id, 'reseat');
  const decided = (build.feeders.get(event.place.matchUpId) ?? []).find((feeder) =>
    build.resultEvent.has(feeder.matchUpId),
  );
  return decided ? followed(build.resultEvent.get(decided.matchUpId) as number, 'reseat') : UNKNOWN;
}

/** LINE-UPS, read from the stored side: where they stand, whose they are, and who is seated there */
function lineUpEvents(build: Build, seatChanges: SeatChange[]) {
  const { before, after } = build;
  for (const { now, was, sideNumber } of seatChanges) {
    const [held, holds] = [seat(was, sideNumber), seat(now, sideNumber)];
    const samePlayers = sameList(held.lineUp, holds.lineUp);
    const sameLines = held.lineUpAssignments === holds.lineUpAssignments;
    const stayed = held.participantId === holds.participantId;
    if (samePlayers && (!holds.lineUp?.length || (stayed && sameLines))) continue;

    const participantIds = holds.lineUp?.length ? holds.lineUp : (held.lineUp ?? []);
    const lineUpTeamId = teamOfAll(participantIds, holds.lineUp?.length ? after.teamOf : before.teamOf);
    const seatedTeamId = holds.participantId;
    const common = {
      place: placeOf(now),
      sideNumber,
      ...(lineUpTeamId ? { lineUpTeamId } : {}),
      ...(seatedTeamId ? { seatedTeamId } : {}),
    };
    const cause = lineUpCause(build, now, sideNumber);
    if (!holds.lineUp?.length) build.add({ type: 'lineUpRemoved', ...common }, cause);
    else if (!samePlayers) build.add({ type: 'lineUpPlaced', participantIds, ...common }, cause);
    else if (stayed) build.add({ type: 'lineUpRearranged', ...common }, cause);
    // the team changed and the line-up did not: said unless it is the arriving team's own
    else if (!lineUpTeamId || lineUpTeamId !== seatedTeamId) {
      build.add({ type: 'lineUpLeftBehind', participantIds, ...common }, cause);
    }
  }
}

/** a line-up follows its seat's event, else its matchUp's result, else the result of a matchUp that feeds it */
function lineUpCause(build: Build, now: MatchUpState, sideNumber: number): AccountCause {
  const because = build.seatEvent.get(pair(now.matchUpId, sideNumber));
  if (because) return followed(because.id, because.rule);
  const scored = build.resultEvent.get(now.matchUpId);
  if (scored) return followed(scored, 'line');
  const source = (build.feeders.get(now.matchUpId) ?? []).find((feeder) => build.resultEvent.has(feeder.matchUpId));
  if (!source) return UNKNOWN;
  return followed(build.resultEvent.get(source.matchUpId) as number, linkRule(linkOf(source, now.matchUpId)));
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
