import { addMatchUpScheduleItems } from '@Mutate/matchUps/schedule/scheduleItems/scheduleItems';
import { matchUpsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { cloneData } from '@Tools/cloneState';

// constants and types
import type { MatchUp, MatchUpSchedule, Structure } from '@Types/tournamentTypes';
import type { OutcomeRequest, OutcomePlan, PlanArgs } from '../types';
import type { OutcomeOp } from '../ops';

// A valid note belongs to the addressed result. A separate proof in
// notedDoubleExit also sends it to the exits that call produces.
export function notesReason(request: OutcomeRequest): boolean {
  return !!request.carries?.notes && !request.matchUpId;
}

export function withResultFields(args: PlanArgs, plan: (args: PlanArgs) => OutcomePlan): OutcomePlan {
  const { request } = args;
  const { notes, schedule } = request.carries ?? {};
  if ((!notes && !schedule) || !request.matchUpId) return plan(args);
  // A schedule alone on an unplayed line also preserves the team line-ups.
  const attached = request.winningSide || request.matchUpStatus || request.score;
  const scheduledOps = attached ? scheduleOps(args, request.matchUpId) : [];
  // Schedules that cannot be resolved against the stored match still need
  // the original validation and error. Never lose a schedule on success.
  const carries = schedule && !scheduledOps.length ? { schedule } : undefined;
  const result = plan({ ...args, request: { ...request, carries } });
  if (!result.ops || result.recordedResult) return result;
  const ops = [...scheduledOps, ...result.ops];
  if (notes) {
    // A correction may clear and re-enter. The final write owns the note.
    for (let i = ops.length - 1; i >= 0; i--) {
      const op = ops[i];
      if (op.op !== 'setMatchUpResult' || op.matchUpId !== request.matchUpId) continue;
      ops[i] = { ...op, notes };
      return { ...result, ops };
    }
    // A repeated award can already stand exactly as entered.
    ops.unshift({ op: 'setMatchUpNotes', matchUpId: request.matchUpId, notes });
  }
  return { ...result, ops };
}

export function scheduleReason(args: PlanArgs): boolean {
  return !!args.request.carries?.schedule && !scheduledFor(args);
}

/** the schedule the plan writes, once per request: the reason and the ops both read it */
type ScheduleWrite = { schedule: MatchUpSchedule; timeItems?: MatchUp['timeItems'] };
const scheduled = new WeakMap<OutcomeRequest, ScheduleWrite | undefined>();

/** The view validated the linked draw. Use the scheduling module on
 * the one match to collect its schedule and ordered time items. */
function scheduledFor({ tournamentRecord, drawDefinition, request, view }: PlanArgs): ScheduleWrite | undefined {
  if (scheduled.has(request)) return scheduled.get(request);
  const schedule = request.carries?.schedule;
  const matchUpId = request.matchUpId;
  let written: ScheduleWrite | undefined;
  if (schedule && drawDefinition && tournamentRecord && matchUpId) {
    const args = { tournamentRecord, matchUpId, schedule, disableNotice: true };
    // A line's schedule belongs to the line. Keep the dual as its
    // container while resolving the nested schedule.
    const dual = view.line?.dualMatchUpId;
    const structure = view.scheduleRefusal ? undefined : holdingStructure(drawDefinition.structures, dual ?? matchUpId);
    const stored = matchUpsOf(structure)?.find((matchUp) => matchUp.matchUpId === (dual ?? matchUpId));
    if (structure && stored) {
      const copy = cloneData(stored);
      const scratch = { ...drawDefinition, structures: [{ ...structure, matchUps: [copy] } as Structure] };
      const result = addMatchUpScheduleItems({ ...args, drawDefinition: scratch });
      const target = dual ? copy.tieMatchUps?.find((line) => line.matchUpId === matchUpId) : copy;
      if (!result.error && target) {
        // play times and court allocations are stored as time items, beside the schedule
        const held = dual ? stored.tieMatchUps?.find((line) => line.matchUpId === matchUpId) : stored;
        const timed = target.timeItems?.length !== held?.timeItems?.length;
        written = { schedule: target.schedule ?? {}, ...(timed && { timeItems: target.timeItems }) };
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
