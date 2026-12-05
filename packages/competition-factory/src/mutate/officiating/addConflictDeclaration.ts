import { nowIso } from '@Tools/clock';
import { UUID } from '@Tools/UUID';

// constants
import { INVALID_VALUES, type ErrorType } from '@Constants/errorConditionConstants';
import { MISSING_OFFICIAL_RECORD } from '@Constants/officiatingConstants';
import { SUCCESS } from '@Constants/resultConstants';

// types
import type { OfficialConflictDeclaration, OfficialRecord } from '@Types/officiatingTypes';
import type { Extension } from '@Types/tournamentTypes';

type AddConflictDeclarationArgs = {
  officialRecord: OfficialRecord;
  declarationId?: string;
  organisationId?: string;
  participantId?: string;
  relationship?: string;
  declaredAt?: string;
  declaredBy?: string;
  personId?: string;
  notes?: string;
  extensions?: Extension[];
};

/**
 * Record a relationship the official has declared. At least one of personId,
 * participantId or organisationId is required — a declaration that names nothing
 * can never match a participant, so accepting one would create a record that
 * looks like a disclosure while checking nothing.
 */
export function addConflictDeclaration({
  officialRecord,
  declarationId,
  organisationId,
  participantId,
  relationship,
  declaredAt,
  declaredBy,
  personId,
  notes,
  extensions,
}: AddConflictDeclarationArgs): {
  error?: ErrorType;
  context?: { message: string };
  declaration?: OfficialConflictDeclaration;
  declarationId?: string;
  success?: boolean;
} {
  if (!officialRecord) return { error: MISSING_OFFICIAL_RECORD };
  if (!personId && !participantId && !organisationId) {
    return {
      error: INVALID_VALUES,
      context: { message: 'One of personId, participantId or organisationId is required' },
    };
  }

  const now = nowIso();

  const declaration: OfficialConflictDeclaration = {
    declarationId: declarationId || UUID(),
    personId,
    participantId,
    organisationId,
    relationship,
    declaredAt: declaredAt ?? now,
    declaredBy,
    notes,
    extensions: extensions ?? [],
  };

  officialRecord.conflictDeclarations = [...(officialRecord.conflictDeclarations ?? []), declaration];
  officialRecord.updatedAt = now;

  return { ...SUCCESS, declaration, declarationId: declaration.declarationId };
}
