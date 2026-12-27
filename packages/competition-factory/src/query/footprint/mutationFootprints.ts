import { ALTERNATE, WITHDRAWN } from '@Constants/entryStatusConstants';
import type { FootprintShard } from '@Types/footprintTypes';

export type { FootprintShard } from '@Types/footprintTypes';

export type MethodFootprint = {
  shards: FootprintShard[];
  drawIds?: string[];
  eventIds?: string[];
  // For event-context queries: the named draw must actually belong to this event. Not a loader assertion.
  drawEventIds?: Record<string, string>;
};

export type FootprintContext = {
  // the tournament whose footprint is asked for, when several are loaded; without it, the footprint is the method's
  // whole reach, and a method spanning tournaments needs every record whole
  tournamentId?: string;
  // the tournament a method without `params.tournamentId` runs against
  activeTournamentId?: string;
};

type FootprintRule = (params: Record<string, any>, context: FootprintContext) => MethodFootprint;

const TOURNAMENT: MethodFootprint = { shards: ['tournament'] };
// a tournament the method does not run against: only the shell, which every footprint holds
const SHELL: MethodFootprint = { shards: ['shell'] };

const ids = (one?: string, many?: string[]): string[] => [...(many ?? []), ...(one ? [one] : [])];

/** One draw, named by `drawId`. Without it the draw is found by walking every event, so the whole record is needed. */
const drawScoped =
  (extra: FootprintShard[] = []): FootprintRule =>
  (params) =>
    params?.drawId ? { shards: ['shell', 'draw', ...extra], drawIds: [params.drawId] } : TOURNAMENT;

// A write to a matchUp's date, court or court order is settled at the end of the engine call: to find the written
// matchUp a free row, every matchUp on that court that day is read, in any draw (settleCourtRows.ts), so the whole
// record is read. Only the written matchUp moves
const GRID_PLACEMENT = ['scheduledDate', 'courtId', 'courtOrder'];
// a date-time given to a matchUp with no date dates it (scheduledTime.ts), which can put it on a court row
const timeCarriesDate = (scheduledTime: unknown) =>
  typeof scheduledTime === 'string' && /^\d{4}-\d{2}-\d{2}/.test(scheduledTime);
const placesOnGrid = (schedule: unknown) =>
  !!schedule &&
  typeof schedule === 'object' &&
  (GRID_PLACEMENT.some((key) => key in schedule) ||
    timeCarriesDate((schedule as { scheduledTime?: unknown }).scheduledTime));

const scheduleRule: FootprintRule = (params, context) =>
  placesOnGrid(params?.schedule) ? TOURNAMENT : drawScoped()(params, context);

const scoreRule: FootprintRule = (params, context) => {
  // a score that also schedules is settled as a schedule
  if (placesOnGrid(params?.schedule)) return TOURNAMENT;
  // decided from the draw and the participants it references: a TEAM line given a winner is asked whether its own sides
  // hold a participant (`teamReason`, `lineValidToScore`)
  return drawScoped(['drawParticipants'])(params, context);
};

// each outcome is a score entry in the draw it names, in the tournament it names, which the method refuses to look for
// anywhere else; asked for one tournament, the footprint is that tournament's outcomes, and without one, outcomes
// across tournaments are more than one record's footprint can say
const bulkStatusRule: FootprintRule = (params, context) => {
  const all: { tournamentId?: string; drawId?: string }[] = Array.isArray(params?.outcomes) ? params.outcomes : [];
  if (context.tournamentId && all.some((outcome) => !outcome?.tournamentId)) return TOURNAMENT;
  const outcomes = context.tournamentId ? all.filter((o) => o.tournamentId === context.tournamentId) : all;
  if (context.tournamentId && all.length && !outcomes.length) return SHELL;
  const tournamentIds = new Set(outcomes.map((outcome) => outcome?.tournamentId));
  const drawIds = outcomes.map((outcome) => outcome?.drawId).filter((drawId): drawId is string => !!drawId);
  if (!outcomes.length || tournamentIds.size > 1 || drawIds.length < outcomes.length) return TOURNAMENT;
  return { shards: ['shell', 'draw', 'drawParticipants'], drawIds: [...new Set(drawIds)] };
};

// a TEAM matchUp's lineUps: one player, one team, per event (the rosters among the participants, the lineUps of every
// draw of the event), and a doubles pair the lineUp names is created among the participants
const lineUpsRule: FootprintRule = (params) =>
  params?.drawId && params?.eventId
    ? {
        shards: ['shell', 'draw', 'eventDraws', 'participants'],
        eventIds: [params.eventId],
        drawIds: [params.drawId],
      }
    : TOURNAMENT;

const removeAssignmentRule: FootprintRule = (params, context) => {
  // withdrawing or making an alternate rewrites the participant's entries across every draw of the event; a pair
  // destroyed on the way splits into its individuals
  if ([ALTERNATE, WITHDRAWN].includes(params?.entryStatus)) {
    if (!params?.drawId || !params?.eventId) return TOURNAMENT;
    return {
      shards: ['shell', 'draw', 'eventDraws', 'participants'],
      eventIds: [params.eventId],
      drawIds: [params.drawId],
    };
  }
  return drawScoped()(params, context);
};

const matchUpFormatRule: FootprintRule = (params) => {
  const drawIds = ids(params?.drawId, params?.drawIds);
  const eventIds = ids(params?.eventId, params?.eventIds);
  if (drawIds.length) return { shards: ['shell', 'draw'], drawIds };
  if (!eventIds.length) return TOURNAMENT; // every event of the tournament
  const structural =
    params?.force ||
    params?.scheduledDates ||
    params?.structureIds?.length ||
    params?.structureId ||
    Array.isArray(params?.stages) ||
    Array.isArray(params?.stageSequences);
  // unscoped, only `event.matchUpFormat` changes: the shell
  return structural ? { shards: ['shell', 'eventDraws'], eventIds } : { shards: ['shell'] };
};

// publishing state that lives on the tournament itself (its publish timeItem): order of play, participants, information.
// Unpublishing asks whether anything else is still published, which reads the events' publish timeItems, all in the
// shell: an event's `published` is derived from its timeItem, never from which of its draws are present. Each of these
// methods writes every tournament it is given, and each one's write is to that tournament's shell.
const tournamentPublishing: FootprintRule = () => SHELL;

// publishing state on one event's own timeItem. The event is found by `eventId` in the shell; a `drawId` given is
// resolved too (and finds the event when no `eventId` is), so its draw is loaded
const eventPublishing: FootprintRule = (params) => {
  if (params?.drawId) return { shards: ['shell', 'draw'], drawIds: [params.drawId] };
  return params?.eventId ? SHELL : TOURNAMENT;
};

// `setEventDisplay` writes the event's publish timeItem and announces the event as a whole (MODIFY_EVENT carries the
// event with every drawDefinition), so the event's draws are read for the notice
const eventDisplay: FootprintRule = (params) =>
  params?.eventId
    ? {
        shards: ['shell', ...(params.drawId ? (['draw'] as FootprintShard[]) : []), 'eventDraws'],
        drawIds: params.drawId ? [params.drawId] : [],
        eventIds: [params.eventId],
      }
    : TOURNAMENT;

export const mutationFootprints: Record<string, FootprintRule> = {
  // score entry
  setMatchUpStatus: scoreRule,
  bulkMatchUpStatusUpdate: bulkStatusRule,
  applyLineUps: lineUpsRule,

  // positions
  // a participant placed must be one of the tournament's, asked of every participant: one not yet in the draw is not
  // among the participants the draw references
  assignDrawPosition: (params, context) => drawScoped(params?.participantId ? ['participants'] : [])(params, context),
  assignDrawPositionBye: drawScoped(),
  removeDrawPositionAssignment: removeAssignmentRule,

  // scheduling: the schedule lives on the matchUp; courts and venues resolve from the shell
  addMatchUpScheduleItems: scheduleRule,
  // the date, the court and the court order place a matchUp on a court row: settled against the whole record
  addMatchUpScheduledTime: (params, context) =>
    timeCarriesDate(params?.scheduledTime) ? TOURNAMENT : drawScoped()(params, context),
  addMatchUpStartTime: drawScoped(),
  addMatchUpEndTime: drawScoped(),
  addMatchUpStopTime: drawScoped(),
  addMatchUpResumeTime: drawScoped(),
  assignMatchUpVenue: drawScoped(),
  // officials are participants (role OFFICIAL); the conflict-of-interest gate reads their groupings
  addMatchUpOfficial: drawScoped(['participants']),

  // desk: the in-context matchUp hydrates its sides
  checkInParticipant: drawScoped(['drawParticipants']),
  checkOutParticipant: drawScoped(['drawParticipants']),
  // both resolve the in-context matchUp and hand it to checkInParticipant or checkOutParticipant
  toggleParticipantCheckInState: drawScoped(['drawParticipants']),
  setParticipantCheckInState: drawScoped(['drawParticipants']),

  // publishing. `publishEvent` is not declared: it reads every draw of its event, and its PUBLISH_EVENT notice, built
  // whenever the topic has a subscriber (which a footprint cannot see), carries event data whose tournament info
  // counts the drawDefinitions of every event. It needs the whole record.
  publishOrderOfPlay: tournamentPublishing,
  unPublishOrderOfPlay: tournamentPublishing,
  publishParticipants: tournamentPublishing,
  unPublishParticipants: tournamentPublishing,
  publishTournamentInfo: tournamentPublishing,
  unPublishTournamentInfo: tournamentPublishing,
  unPublishEvent: eventPublishing,
  publishEventSeeding: eventPublishing,
  unPublishEventSeeding: eventPublishing,
  setEventDisplay: eventDisplay,

  setMatchUpFormat: matchUpFormatRule,
};

// the declared methods that reach more than the one tournament they run against; each reads `context.tournamentId`
const MULTI_TOURNAMENT_METHODS = new Set(['bulkMatchUpStatusUpdate']);

export function getMethodFootprint(
  method: string,
  params: Record<string, any> | undefined,
  context: FootprintContext = {},
): MethodFootprint {
  // own keys only: a method name is caller input, and `constructor` or `toString` would otherwise dispatch to the
  // Object.prototype function of that name as if it were a rule
  const rule = Object.hasOwn(mutationFootprints, method) ? mutationFootprints[method] : undefined;
  if (!rule) return TOURNAMENT;
  // asked for one tournament: a declared method that runs against another needs only this one's shell. A method whose
  // tournament cannot be named is answered as if it ran against this one.
  const runsAgainst = params?.tournamentId ?? context.activeTournamentId;
  if (
    context.tournamentId &&
    runsAgainst &&
    runsAgainst !== context.tournamentId &&
    !MULTI_TOURNAMENT_METHODS.has(method)
  )
    return SHELL;
  return rule(params ?? {}, context);
}
