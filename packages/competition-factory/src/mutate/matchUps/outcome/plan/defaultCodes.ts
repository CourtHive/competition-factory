import { indexed } from './planShared';

// constants and types
import { DEFAULTED } from '@Constants/matchUpStatusConstants';
import type { OutcomeView } from '../types';
import type { OutcomeOp } from '../ops';

/**
 * A scoring policy can name codes for a match that is defaulted before both its sides are known. They are written with
 * the default, wherever it lands, and leave with it.
 */
export function withDefaultCodes(before: OutcomeView, ops: OutcomeOp[], after?: OutcomeView): OutcomeOp[] {
  const codes = before.draw.incompleteAssignmentCodes;
  if (!Array.isArray(codes) || !after) return ops;
  const written = new Set<string>();
  return ops
    .toReversed()
    .map((op): OutcomeOp => {
      if (op.op !== 'setMatchUpResult' || written.has(op.matchUpId)) return op;
      written.add(op.matchUpId);
      const held = indexed(before, op.matchUpId)?.processCodes ?? [];
      const now = indexed(after, op.matchUpId);
      const defaulted = now?.matchUpStatus === DEFAULTED;
      if (!defaulted && indexed(before, op.matchUpId)?.matchUpStatus !== DEFAULTED) return op;
      const complete = now?.sides?.length === 2 && now.sides.every((side) => side.participantId);
      if (defaulted && complete) return op;
      const others = held.filter((code) => !codes.includes(code));
      return { ...op, processCodes: defaulted ? [...new Set([...held, ...codes])] : others };
    })
    .toReversed();
}
