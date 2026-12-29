import { addMatchUpScheduleItems } from '@Mutate/matchUps/schedule/scheduleItems/scheduleItems';
import { matchUpsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { cloneData } from '@Tools/cloneState';

// constants and types
import type { MatchUp, MatchUpSchedule, Structure } from '@Types/tournamentTypes';
import type { OutcomeRequest, PlanArgs } from '../types';
import type { OutcomeOp } from '../ops';

// A valid note belongs to the addressed result. A separate proof in
// notedDoubleExit also sends it to the exits that call produces.
export function notesReason(request: OutcomeRequest): boolean {
  return !!request.carries?.notes && !request.matchUpId;
}

type ScheduleArgs = Pick<PlanArgs, 'request' | 'view' | 'tournamentRecord' | 'drawDefinition'>;

// Separate the submitted fields before choosing a refusal, direction or plan.
// A schedule on its own is the operation: it keeps an unplayed line's players.
// An unresolved schedule still needs the scheduling module's validation.
export function separateResultFields(args: ScheduleArgs) {
  const { request } = args;
  const { schedule, notes } = request.carries ?? {};
  const id = request.matchUpId;
  if (!id) return;
  const attached = request.winningSide || request.matchUpStatus || request.score;
  const scheduled = schedule && attached ? scheduleOps(args, id) : [];
  const carries = schedule && !scheduled.length ? { schedule } : undefined;
  return { request: { ...request, carries }, scheduled, notes, id };
}

export function withResultFields(
  fields: NonNullable<ReturnType<typeof separateResultFields>>,
  planned: OutcomeOp[],
): OutcomeOp[] {
  const { scheduled, notes, id } = fields;
  // An empty note on a result has always left an existing note in place.
  // Clearing the note is a separate setMatchUpNotes call.
  if (!notes && !scheduled.length) return planned;
  const ops = [...scheduled, ...planned];
  if (notes) {
    // A correction may clear and re-enter. The final write owns the note.
    for (let i = ops.length - 1; i >= 0; i--) {
      const op = ops[i];
      if (op.op !== 'setMatchUpResult' || op.matchUpId !== id) continue;
      ops[i] = { ...op, notes };
      return ops;
    }
    // A repeated award may have no result write to announce or date.
    ops.unshift({ op: 'setMatchUpNotes', matchUpId: id, notes }, { op: 'stampUpdatedAt', entity: 'matchUp', id });
  }
  return ops;
}

export function scheduleReason(args: PlanArgs): boolean {
  return !!args.request.carries?.schedule && !scheduledFor(args);
}

/** the schedule the plan writes, once per request: the reason and the ops both read it */
type ScheduleWrite = { schedule: MatchUpSchedule; timeItems?: MatchUp['timeItems'] };
const scheduled = new WeakMap<OutcomeRequest, ScheduleWrite | undefined>();

/** The view validated the linked draw. Use the scheduling module on
 * the one match to collect its schedule and ordered time items. */
function scheduledFor({ tournamentRecord, drawDefinition, request, view }: ScheduleArgs): ScheduleWrite | undefined {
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

export function scheduleOps(args: ScheduleArgs, matchUpId: string): OutcomeOp[] {
  const schedule = args.request.carries?.schedule && scheduledFor(args);
  return schedule ? [{ op: 'setMatchUpSchedule', matchUpId, ...schedule }] : [];
}
