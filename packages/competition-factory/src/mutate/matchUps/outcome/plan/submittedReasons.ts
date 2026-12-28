import { carriedExitStatus } from '@Helpers/drawTopology/sideExitProvenance';
import { isDoubleExit } from '@Validators/isExit';
import { indexed } from './planShared';

// constants and types
import type { OutcomeRequest, OutcomeView } from '../types';
import { BYE } from '@Constants/matchUpStatusConstants';
import type { OutcomeOp } from '../ops';

type ResultOp = Extract<OutcomeOp, { op: 'setMatchUpResult' }>;

/**
 * A submitted reason describes a result and decides nothing. The call is planned as the same call without it
 * (`withoutReasons`), and the reason is then written on the source and where the exit it describes lands
 * (`withReasons`).
 */
export function withoutReasons(request: OutcomeRequest): OutcomeRequest | undefined {
  const reasons = request.statusReasons;
  if (!reasons?.input.submitted) return undefined;
  return { ...request, statusReasons: { ...reasons, input: { ...reasons.input, submitted: undefined } } };
}

type ReasonArgs = {
  /** the draw the program leaves */
  after: () => OutcomeView | undefined;
  request: OutcomeRequest;
  view: OutcomeView;
  ops: OutcomeOp[];
};

/** Undefined when the program leaves the source with another result than its own: nothing to write the reason on. */
export function withReasons({ request, view, ops, after }: ReasonArgs): OutcomeOp[] | undefined {
  const { matchUpId, statusReasons } = request;
  const own = ops.findLast((op): op is ResultOp => op.op === 'setMatchUpResult' && op.matchUpId === matchUpId);
  const repeated = own ? [] : repeatedResult(request, view);
  if (!repeated) return undefined;

  const winningSide = own ? own.winningSide : view.existing.winningSide;
  const code = winningSide && statusReasons?.input.submitted?.sideStatusCodes?.[3 - winningSide];
  const landings = code ? landingSides(matchUpId, ops, after) : undefined;
  const written = ops.map((op): OutcomeOp => {
    if (op.op !== 'setMatchUpResult') return op;
    if (op.matchUpId === matchUpId) return { ...op, statusReasons };
    const sideNumber = landings?.get(op.matchUpId);
    return code && sideNumber ? { ...op, carriedReason: { sideNumber, code } } : op;
  });
  return [...repeated, ...written];
}

/** The same result entered again writes nothing but its reasons. */
function repeatedResult({ matchUpId, statusReasons, ...request }: OutcomeRequest, view: OutcomeView) {
  const { matchUpStatus, winningSide } = view.existing;
  if (!matchUpId || !matchUpStatus || request.matchUpStatus !== matchUpStatus) return undefined;
  if ((request.winningSide ?? undefined) !== winningSide || request.score || request.matchUpFormat) return undefined;
  return [
    {
      op: 'setMatchUpResult',
      matchUpId,
      matchUpStatus,
      statusReasons,
      omitUndefinedResultKeys: 'keepScore',
      ...(winningSide ? { winningSide: winningSide as 1 | 2 } : {}),
    },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
  ] satisfies OutcomeOp[];
}

/** The side this call's exit lands on, beside its loser. A BYE passed on the way holds the receipt and no reason. */
function landingSides(matchUpId: string | undefined, ops: OutcomeOp[], after: ReasonArgs['after']) {
  const landings = new Map<string, 1 | 2>();
  const received = new Set(ops.flatMap((op) => (op.op === 'mergeSideExitProvenance' ? [op.matchUpId] : [])));
  const view = received.size ? after() : undefined;
  if (!view) return landings;

  // The player carries the exit on, past a BYE or out of a match it lost for them, and the next receipt names that
  // match. A double exit sends nobody on: what it produces has no reason.
  const sources = new Set([matchUpId]);
  for (const source of sources) {
    for (const receiver of received) {
      const landing = indexed(view, receiver);
      const side = ([1, 2] as const).find((sideNumber) => {
        const receipt = landing?.sideExitProvenance?.[sideNumber];
        if (!receipt || receipt.sourceMatchUpId !== source || !carriedExitStatus(receipt)) return false;
        return !isDoubleExit(receipt.previousMatchUpStatus);
      });
      if (!side) continue;
      sources.add(receiver);
      if (landing?.matchUpStatus !== BYE) landings.set(receiver, side);
    }
  }
  return landings;
}
