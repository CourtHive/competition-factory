import {
  MATCHUP_NOT_FOUND,
  STRUCTURE_NOT_FOUND,
  MISSING_TOURNAMENT_RECORD,
  MISSING_DRAW_DEFINITION,
  MISSING_MATCHUP_ID,
} from '@Constants/errorConditionConstants';
import type { ResultType, MatchUpsMap } from '@Types/factoryTypes';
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
// An attached schedule can fail independently, before any write.
export function separateResultFields(
  args: Omit<ScheduleArgs, 'view'> & { matchUpsMap?: MatchUpsMap },
  view: ScheduleArgs['view'],
) {
  const { request } = args;
  const { schedule, notes } = request.carries ?? {};
  const id = request.matchUpId;
  if (!id || (!schedule && notes === undefined)) return;
  const attached = request.winningSide || request.matchUpStatus || request.score;
  // Without a tournament record the direct caller cannot schedule. Keep
  // the unresolved request so only plans that already handle it can run.
  const carries = schedule && (!attached || !args.tournamentRecord) ? { schedule } : undefined;
  const plan = schedule && attached ? scheduledFor({ ...args, view }) : undefined;
  const current = notes && args.matchUpsMap?.drawMatchUps.find((m) => m.matchUpId === id)?.notes;
  return {
    request: { ...request, carries },
    scheduled: scheduleWrites(plan, id),
    notes: notes === current ? undefined : notes,
    failure: plan?.failure,
    id,
  };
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
  return !!args.request.carries?.schedule && !scheduledFor(args).write;
}

/** the schedule the plan writes, once per request: the reason and the ops both read it */
type ScheduleWrite = { schedule: MatchUpSchedule; timeItems?: MatchUp['timeItems'] };
type SchedulePlan = { write?: ScheduleWrite; failure?: ResultType };
const scheduled = new WeakMap<OutcomeRequest, SchedulePlan>();

// The caller adds the outer frame. A schedule write has its own inner
// frame, while a missing match or structure is a lookup failure.
function scheduleWriteFailure(result: ResultType): SchedulePlan {
  return { failure: { ...result, stack: ['setMatchUpStatus'] } };
}

function scheduledFor(args: ScheduleArgs): SchedulePlan {
  const cached = scheduled.get(args.request);
  if (cached) return cached;
  const plan = planSchedule(args);
  scheduled.set(args.request, plan);
  return plan;
}

/** The view validated the linked draw. Use the scheduling module on
 * the one match to collect its schedule and ordered time items. */
function planSchedule({ tournamentRecord, drawDefinition, request, view }: ScheduleArgs): SchedulePlan {
  const schedule = request.carries?.schedule;
  const matchUpId = request.matchUpId;
  if (!schedule || view.scheduleRefusal) return {};
  if (!matchUpId) return { failure: { error: MISSING_MATCHUP_ID } };
  if (!drawDefinition) return { failure: { error: MISSING_DRAW_DEFINITION } };
  if (!tournamentRecord) return scheduleWriteFailure({ error: MISSING_TOURNAMENT_RECORD });
  // Keep the parent match around a line while the scheduling module resolves it.
  const dual = view.line?.dualMatchUpId;
  const structure = holdingStructure(drawDefinition.structures, dual ?? matchUpId);
  const stored = matchUpsOf(structure)?.find((m) => m.matchUpId === (dual ?? matchUpId));
  if (!structure || !stored) return { failure: { error: MATCHUP_NOT_FOUND } };
  if (!structure.structureId) return { failure: { error: STRUCTURE_NOT_FOUND } };
  const copy = cloneData(stored);
  const scratch = { ...drawDefinition, structures: [{ ...structure, matchUps: [copy] } as Structure] };
  const result = addMatchUpScheduleItems({
    tournamentRecord,
    matchUpId,
    schedule,
    disableNotice: true,
    drawDefinition: scratch,
  });
  if (result.error) return scheduleWriteFailure(result);
  const target = dual ? copy.tieMatchUps?.find((m) => m.matchUpId === matchUpId) : copy;
  if (!target) return { failure: { error: MATCHUP_NOT_FOUND } };
  // Play times and court allocations are stored as time items beside the schedule.
  const held = dual ? stored.tieMatchUps?.find((m) => m.matchUpId === matchUpId) : stored;
  const timed = target.timeItems?.length !== held?.timeItems?.length;
  return { write: { schedule: target.schedule ?? {}, ...(timed && { timeItems: target.timeItems }) } };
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
  return args.request.carries?.schedule ? scheduleWrites(scheduledFor(args), matchUpId) : [];
}

function scheduleWrites(plan: SchedulePlan | undefined, matchUpId: string): OutcomeOp[] {
  return plan?.write ? [{ op: 'setMatchUpSchedule', matchUpId, ...plan.write }] : [];
}
