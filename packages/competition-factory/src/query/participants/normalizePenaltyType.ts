import { INVALID_VALUES } from '@Constants/errorConditionConstants';

/**
 * Legacy penalty types and their `PenaltyTypeEnum` codes. The factory stores penalty CODES. From 8.0.0 a write
 * (`addPenalty`, `modifyPenalty`) REFUSES a legacy value (`legacyPenaltyTypeRefusal`); a saved record may still hold
 * one, so readers (`getTournamentPenalties`, `detectLegacyShape`) read it as its code and `migrateTournamentRecord`
 * rewrites it. Anything else passes through untouched: a caller may use a vocabulary of its own.
 *
 * - two misspelled `PenaltyTypeEnum` codes, 2026-10-02 (#5117): `EQUIMENT_VIOLATION`, `FAILUIRE_TO_SIGN_IN`
 * - every display label `penaltyConstants` carried before its values became codes, including the two misspelled
 *   labels corrected 2026-10-05 (Q4): `'Unsportmanlike Conduct'`, `'Puncuality'`
 */
export const LEGACY_PENALTY_TYPES: Readonly<Record<string, string>> = {
  EQUIMENT_VIOLATION: 'EQUIPMENT_VIOLATION',
  FAILUIRE_TO_SIGN_IN: 'FAILURE_TO_SIGN_IN',

  Coaching: 'COACHING',
  'Ball Abuse': 'BALL_ABUSE',
  'Racket Abuse': 'RACKET_ABUSE',
  'Verbal Abuse': 'VERBAL_ABUSE',
  'Physical Abuse': 'PHYSICAL_ABUSE',
  'Audible Obscenity': 'AUDIBLE_OBSCENITY',
  'Visible Obscenity': 'VISIBLE_OBSCENITY',
  'Time Violation': 'TIME_VIOLATION',
  'Unsportsmanlike Conduct': 'UNSPORTSMANLIKE_CONDUCT',
  'Unsportmanlike Conduct': 'UNSPORTSMANLIKE_CONDUCT',
  'Dress Code Violation': 'DRESS_CODE_VIOLATION',
  'Equipment Violation': 'EQUIPMENT_VIOLATION',
  'Leaving the court': 'LEAVING_THE_COURT',
  'Failure to complete': 'FAILURE_TO_COMPLETE',
  'No Show': 'NO_SHOW',
  Other: 'OTHER',
  Punctuality: 'PUNCTUALITY',
  Puncuality: 'PUNCTUALITY',
  'Failure to sign in': 'FAILURE_TO_SIGN_IN',
  'Failure to sign out': 'FAILURE_TO_SIGN_OUT',
};

/** A stored penalty type read as its code: a legacy value becomes its code, anything else is returned as given. */
export function normalizePenaltyType<T>(penaltyType: T): T {
  return (
    typeof penaltyType === 'string' && Object.hasOwn(LEGACY_PENALTY_TYPES, penaltyType)
      ? LEGACY_PENALTY_TYPES[penaltyType]
      : penaltyType
  ) as T;
}

/**
 * The refusal a write returns for a legacy penalty type (8.0.0): `INVALID_VALUES`, naming the value and the code that
 * replaces it. Undefined for any other value.
 */
export function legacyPenaltyTypeRefusal(penaltyType: unknown) {
  if (typeof penaltyType !== 'string' || !Object.hasOwn(LEGACY_PENALTY_TYPES, penaltyType)) return undefined;
  return {
    error: INVALID_VALUES,
    context: { penaltyType, code: LEGACY_PENALTY_TYPES[penaltyType] },
    info: 'legacy penalty type: store its PenaltyTypeEnum code',
  };
}
