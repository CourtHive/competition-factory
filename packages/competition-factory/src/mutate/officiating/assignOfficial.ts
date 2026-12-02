import { conflictInputsFrom } from '@Query/officiating/conflictEvaluationInputs';
import { getOfficialConflicts } from '@Query/officiating/getOfficialConflicts';
import { nowIso } from '@Tools/clock';
import { UUID } from '@Tools/UUID';

// constants
import { INVALID_VALUES, type ErrorType } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import {
  MISSING_OFFICIAL_RECORD,
  OFFICIAL_CONFLICT_OF_INTEREST,
  ASSIGN_PROPOSED,
} from '@Constants/officiatingConstants';

// types
import type { Extension, Participant } from '@Types/tournamentTypes';
import type {
  ConflictEvaluationInputs,
  OfficialConflict,
  OfficialAssignment,
  OfficialRecord,
} from '@Types/officiatingTypes';

type AssignOfficialArgs = ConflictEvaluationInputs & {
  officialRecord: OfficialRecord;
  assignmentId?: string;
  tournamentId: string;
  roleSubtype: string;
  assignedDate?: string;
  startDate?: string;
  endDate?: string;
  assignedBy?: string;
  notes?: string;
  extensions?: Extension[];
  /** Conflict-of-interest gate — opt-in. Supply a policy (via ConflictEvaluationInputs) AND the
   *  tournament's participants to have the assignment checked; a BLOCK-severity conflict refuses it.
   *  Omitting policyDefinitions skips the check entirely. The rest of the conflict inputs come from
   *  ConflictEvaluationInputs and are forwarded whole. */
  participants?: Participant[];
};

export function assignOfficial(params: AssignOfficialArgs): {
  error?: ErrorType;
  context?: { message: string };
  assignment?: OfficialAssignment;
  assignmentId?: string;
  conflicts?: OfficialConflict[];
  success?: boolean;
} {
  const {
    officialRecord,
    assignmentId,
    participants,
    tournamentId,
    roleSubtype,
    assignedDate,
    startDate,
    endDate,
    assignedBy,
    notes,
    extensions,
  } = params;

  if (!officialRecord) return { error: MISSING_OFFICIAL_RECORD };
  if (!tournamentId) return { error: INVALID_VALUES, context: { message: 'Missing tournamentId' } };
  if (!roleSubtype) return { error: INVALID_VALUES, context: { message: 'Missing roleSubtype' } };

  // Forward the conflict inputs WHOLE. Hand-listing them here is what let this route disagree with
  // addMatchUpOfficial about the same conflict — see conflictEvaluationInputs.ts.
  const conflictResult = getOfficialConflicts({
    ...conflictInputsFrom(params),
    participants,
  });
  // A malformed conflict check must not fall through to an unchecked assignment.
  if (conflictResult.error) return { error: conflictResult.error };
  if (conflictResult.blocked) {
    return { error: OFFICIAL_CONFLICT_OF_INTEREST, conflicts: conflictResult.conflicts };
  }

  const conflicts = conflictResult.conflicts ?? [];
  const now = nowIso();

  const assignment: OfficialAssignment = {
    assignmentId: assignmentId || UUID(),
    personId: officialRecord.personId,
    tournamentId,
    roleSubtype,
    status: ASSIGN_PROPOSED,
    assignedDate: assignedDate ?? now.split('T')[0],
    startDate,
    endDate,
    assignedBy,
    notes,
    statusHistory: [
      {
        fromStatus: ASSIGN_PROPOSED,
        toStatus: ASSIGN_PROPOSED,
        transitionedAt: now,
        reason: 'Assignment created',
      },
    ],
    extensions: extensions ?? [],
  };

  officialRecord.assignments.push(assignment);
  officialRecord.updatedAt = now;

  // Non-blocking (WARN) conflicts are returned so the caller can surface them
  // alongside the successful assignment rather than discarding them.
  return conflicts.length
    ? { ...SUCCESS, assignment, assignmentId: assignment.assignmentId, conflicts }
    : { ...SUCCESS, assignment, assignmentId: assignment.assignmentId };
}
