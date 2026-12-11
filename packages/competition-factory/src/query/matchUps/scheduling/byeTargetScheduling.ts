// constants and types
import { CONTAINER } from '@Constants/drawDefinitionConstants';
import { MatchUp, Structure } from '@Types/tournamentTypes';
import {
  ALLOCATE_COURTS,
  ASSIGN_COURT,
  ASSIGN_VENUE,
  COURT_ANNOTATION,
  COURT_ORDER,
  SCHEDULED_DATE,
  SCHEDULED_TIME,
  TIME_MODIFIERS,
} from '@Constants/timeItemConstants';

/**
 * Placement + order-of-play attributes, as `timeItem.itemType` → first-class
 * `matchUp.schedule` attribute. This is the set that answers "does this matchUp
 * hold a place on somebody's schedule?", and the set released when an operator
 * says a BYE should give that place back (`releaseByeScheduling`).
 *
 * Deliberately EXCLUDES the actual-play timestamps (START_TIME / STOP_TIME /
 * RESUME_TIME / END_TIME): those record that something happened on a court and
 * are not ours to erase. A drawPosition cannot be byed while it is active
 * (`DRAW_POSITION_ACTIVE`), so in practice a BYE carries none of them.
 */
const SCHEDULING_ATTRIBUTES: Record<string, string> = {
  [ALLOCATE_COURTS]: 'allocatedCourts',
  [ASSIGN_COURT]: 'courtId',
  [ASSIGN_VENUE]: 'venueId',
  [COURT_ANNOTATION]: 'courtAnnotation',
  [COURT_ORDER]: 'courtOrder',
  [SCHEDULED_DATE]: 'scheduledDate',
  [SCHEDULED_TIME]: 'scheduledTime',
  [TIME_MODIFIERS]: 'timeModifiers',
};

export const SCHEDULING_ITEM_TYPES = new Set(Object.keys(SCHEDULING_ATTRIBUTES));
// `timeOrder`, the order within a time block, is first-class only: it has no itemType to key off
export const SCHEDULING_ATTRIBUTE_NAMES = [...Object.values(SCHEDULING_ATTRIBUTES), 'timeOrder'];

/**
 * Whether a matchUp currently holds placement or order-of-play information.
 *
 * Used to decide whether assigning a BYE is an unambiguous action. If the matchUp
 * holds nothing, there is no operator work at stake and no question to ask.
 *
 * Checks BOTH surfaces: first-class `matchUp.schedule.*` (NATIVE writeMode, what
 * production runs) and legacy `matchUp.timeItems[]` (LEGACY writeMode).
 */
export function matchUpHoldsScheduling({ matchUp }: { matchUp?: MatchUp }): boolean {
  if (!matchUp) return false;

  const schedule = matchUp.schedule as Record<string, any> | undefined;
  if (schedule && SCHEDULING_ATTRIBUTE_NAMES.some((attribute) => schedule[attribute] !== undefined)) return true;

  return !!matchUp.timeItems?.some((timeItem) => timeItem?.itemType && SCHEDULING_ITEM_TYPES.has(timeItem.itemType));
}

/**
 * The matchUps this BYE assignment will set to `BYE` status directly.
 *
 * ROUND_ROBIN (CONTAINER): every matchUp in the group containing the drawPosition.
 * ELIMINATION: the single matchUp at the drawPosition's furthest advancement — the
 * same one the main body picks for BYE-advancement. Derived from `matchUp.drawPositions`
 * and so is safe to compute BEFORE positionAssignments are mutated, which is what lets
 * the ambiguity gate refuse without leaving a half-applied change behind.
 *
 * Does NOT include matchUps a BYE later cascades into; those take the caller's decision
 * (see advanceWinner) rather than re-opening the question mid-cascade.
 */
export function byeTargetMatchUps({
  structure,
  matchUps,
  drawPosition,
}: {
  matchUps?: MatchUp[];
  structure: Structure;
  drawPosition: number;
}): MatchUp[] {
  const containing = (matchUps ?? []).filter((matchUp) => matchUp.drawPositions?.includes(drawPosition));
  if (structure.structureType === CONTAINER) return containing;

  const furthestRoundNumber = containing.reduce(
    (furthest: number | undefined, matchUp) =>
      matchUp.roundNumber && (!furthest || matchUp.roundNumber > furthest) ? matchUp.roundNumber : furthest,
    undefined,
  );
  const target = containing.find((matchUp) => matchUp.roundNumber === furthestRoundNumber);
  return target ? [target] : [];
}

/**
 * Whether a BYE at `drawPosition` would set a matchUp to `BYE` that holds placement or order-of-play information.
 *
 * This is the question an operator position-action must answer with `preserveScheduling`: `assignDrawPositionBye`
 * refuses `MATCHUP_HAS_SCHEDULING` when it is true and `preserveScheduling` is not given, and `positionActions`
 * marks its BYE offer at such a seat with a `preserveScheduling` placeholder. Both ask it here, so the offer and the
 * refusal cannot disagree.
 */
export function byeTargetsHoldScheduling(params: {
  matchUps?: MatchUp[];
  structure: Structure;
  drawPosition: number;
}): boolean {
  return byeTargetMatchUps(params).some((matchUp) => matchUpHoldsScheduling({ matchUp }));
}
