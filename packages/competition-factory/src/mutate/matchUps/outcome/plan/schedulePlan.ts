import { addMatchUpScheduleItems } from '@Mutate/matchUps/schedule/scheduleItems/scheduleItems';
import { matchUpsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { CLEAR_SCORE, REMOVE_DIRECTED } from './planShared';
import { isDoubleExit } from '@Validators/isExit';
import { cloneData } from '@Tools/cloneState';

// constants and types
import type { MatchUp, MatchUpSchedule, Structure } from '@Types/tournamentTypes';
import type { OutcomeRequest, OutcomeView, PlanArgs, Route } from '../types';
import { IN_PROGRESS } from '@Constants/matchUpStatusConstants';
import type { OutcomeOp } from '../ops';

// A double exit can forward notes. In that case notedDoubleExit
// must prove which other matches should get the note.
const NOTED_ROUTES = new Set<Route | undefined>(['winner', 'only-score', REMOVE_DIRECTED, CLEAR_SCORE]);
export function notesReason(request: OutcomeRequest, view: OutcomeView, route?: Route): boolean {
  if (!request.carries?.notes) return false;

  if (view.isTeam || view.line || view.matchUpTieId) return true;
  // The note-only test input can hold functions. Keep the object itself.
  if (typeof request.carries.notes !== 'string')
    return !(
      request.carries.notes.testing === true &&
      route === CLEAR_SCORE &&
      !request.matchUpStatus &&
      !view.existing.winningSide
    );
  if (isDoubleExit(request.matchUpStatus) || isDoubleExit(view.existing.matchUpStatus)) return true;
  if (route === 'clear' && request.matchUpStatus === IN_PROGRESS) return false;
  return !NOTED_ROUTES.has(route);
}

const PLANNED_SCHEDULE = new Set(['scheduledDate', 'scheduledTime', 'courtId', 'venueId', 'courtOrder', 'timeOrder']);

// Start, stop, resume and end are stored as time items. Apply them
// together with the schedule before the result receives its scored time.
const PLAY_TIMES = new Set(['startTime', 'stopTime', 'resumeTime', 'endTime']);
export function scheduleReason(args: PlanArgs): boolean {
  const schedule = args.request.carries?.schedule;
  if (!schedule) return false;
  const timing = !args.view.isTeam && !args.view.line && args.route === 'winner';
  if (Object.keys(schedule).some((key) => !PLANNED_SCHEDULE.has(key) && !(timing && PLAY_TIMES.has(key)))) return true;
  return !scheduledFor(args);
}

/** the schedule the plan writes, once per request: the reason and the ops both read it */
type ScheduleWrite = { schedule: MatchUpSchedule; timeItems?: MatchUp['timeItems'] };
const scheduled = new WeakMap<OutcomeRequest, ScheduleWrite | undefined>();

/** Validate against the linked draw, then use the scheduling module on
 * the one match to collect its schedule and ordered time items. */
function scheduledFor({ tournamentRecord, drawDefinition, request, view }: PlanArgs): ScheduleWrite | undefined {
  if (scheduled.has(request)) return scheduled.get(request);
  const schedule = request.carries?.schedule;
  const matchUpId = request.matchUpId;
  let written: ScheduleWrite | undefined;
  if (schedule && drawDefinition && tournamentRecord && matchUpId) {
    const args = { tournamentRecord, matchUpId, schedule, disableNotice: true };
    const check = addMatchUpScheduleItems({ ...args, drawDefinition, validateOnly: true });
    // A line's schedule belongs to the line. Keep the dual as its
    // container while resolving the nested schedule.
    const dual = view.line?.dualMatchUpId;
    const structure = check.error ? undefined : holdingStructure(drawDefinition.structures, dual ?? matchUpId);
    const stored = matchUpsOf(structure)?.find((matchUp) => matchUp.matchUpId === (dual ?? matchUpId));
    if (structure && stored) {
      const copy = cloneData(stored);
      const scratch = { ...drawDefinition, structures: [{ ...structure, matchUps: [copy] } as Structure] };
      const result = addMatchUpScheduleItems({ ...args, drawDefinition: scratch });
      const target = dual ? copy.tieMatchUps?.find((line) => line.matchUpId === matchUpId) : copy;
      if (!result.error && target) {
        const timed = Object.keys(schedule).some((key) => PLAY_TIMES.has(key));
        written = {
          schedule: target.schedule ?? {},
          ...(timed && target.timeItems ? { timeItems: target.timeItems } : {}),
        };
      }
    }
  }
  scheduled.set(request, written);
  return written;
}

/** the structure whose own matchUps hold the matchUp: a round robin's group, not its container */
function holdingStructure(structures: Structure[] | undefined, matchUpId: string): Structure | undefined {
  for (const structure of structures ?? []) {
    if (matchUpsOf(structure)?.some((matchUp) => matchUp.matchUpId === matchUpId)) return structure;
    const held = holdingStructure(structuresOf(structure), matchUpId);
    if (held) return held;
  }
  return undefined;
}

/** a schedule given to a matchUp that held no result */
export const schedulesUnplayed = ({ request, view }: PlanArgs): boolean =>
  !!request.carries?.schedule && !view.existing.winningSide;

export function scheduleOps(args: PlanArgs, matchUpId: string): OutcomeOp[] {
  const schedule = args.request.carries?.schedule && scheduledFor(args);
  return schedule ? [{ op: 'setMatchUpSchedule', matchUpId, ...schedule }] : [];
}
