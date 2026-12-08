import type { DrawDefinition, PositionAssignment } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import {
  DOUBLE_WALKOVER,
  DOUBLE_DEFAULT,
  TO_BE_PLAYED,
  COMPLETED,
  DEFAULTED,
  WALKOVER,
  RETIRED,
  BYE,
} from '@Constants/matchUpStatusConstants';

/**
 * Defined HERE rather than imported from `@Validators/isExit`, so that ONE harness file runs
 * against any engine version the census needs to compare.
 *
 * `isAnyExit` is a 7.x addition. Overlaying this harness on v6.38.0 to take a baseline threw
 * `isAnyExit is not a function` on EVERY scenario — 249,900 `GENERATION_THROW` records and not one
 * real finding, because the sweep records a generation throw rather than failing on it. The
 * predicate itself is version-independent: `isExit` is byte-identical at v6.38.0 and HEAD, and the
 * two double-exit statuses have been in the vocabulary far longer, so stating it over constants
 * costs nothing and removes the only version-specific import in the harness.
 */
const isAnyExit = (matchUpStatus: any): boolean =>
  [DEFAULTED, WALKOVER, RETIRED, DOUBLE_WALKOVER, DOUBLE_DEFAULT].includes(matchUpStatus);

/**
 * Structural invariants over a draw, asserted after every mutation.
 *
 * These are deliberately the COMPLEMENT of `getStructureInconsistencies`, which already
 * covers WINNING_SIDE_WITHOUT_PARTICIPANT, WINNING_SIDE_ADVANCEMENT_MISMATCH,
 * WINNER_NOT_ADVANCED, DRAW_POSITION_UNASSIGNED, DRAW_POSITIONS_NOT_SORTED,
 * EXIT_CODE_ON_WINNER_SIDE and EXIT_WITHOUT_LOSER. Duplicating those here would double the
 * triage cost for no extra signal, so the matrix runs the repo checker alongside this and
 * reports both.
 *
 * Every rule below is one the engine itself already states somewhere — either as a validator
 * that rejects the shape on input, or as prose in a comment. A propagation path that writes a
 * shape `setMatchUpState` would refuse from a caller is the defect this file exists to catch.
 */

export type InvariantViolation = {
  rule: string;
  matchUpId?: string;
  structureId?: string;
  detail: string;
};

const DOUBLE_EXITS = [DOUBLE_WALKOVER, DOUBLE_DEFAULT];

const hasScoreValue = (score: any): boolean =>
  !!(score?.sets?.length || score?.scoreStringSide1 || score?.scoreStringSide2);

/**
 * A WINNING SIDE HOLDS SOMEBODY: a participant, a qualifier reserved for one, or a BYE (BYE_WON's).
 *
 * `getStructureInconsistencies`' WINNING_SIDE_WITHOUT_PARTICIPANT now asks this of exits too: a single exit to an empty
 * side is PENDING, with no winningSide, until somebody arrives opposite it, whether it was carried there, produced by a
 * double exit or recorded by a director (exit-propagation.md, "The pending exit"). Before that rule this check exempted
 * an exit awarded to an empty seat (6,598 such awards over the exitPropagation, testHarness and corpus suites,
 * 2026-10-21); none is meant now. Only a hydrated matchUp (`hasContext`) names who stands on a side: a stored TEAM
 * matchUp's `sides` hold lineUps and no `participantId`.
 */
function winningSideHoldsNobody(matchUp: any): string | undefined {
  const { winningSide, matchUpStatus, sides } = matchUp;
  if (![1, 2].includes(winningSide) || matchUp.hasContext !== true) return undefined;
  const winner = sides?.find((side: any) => side?.sideNumber === winningSide);
  if (winner?.participantId || winner?.bye || winner?.qualifier) return undefined;
  const provenance = matchUp.sideExitProvenance ?? {};
  return (
    `matchUpStatus ${matchUpStatus} awards winningSide ${winningSide}, which holds no participant` +
    (provenance[winningSide] ? ` and records ${JSON.stringify(provenance[winningSide])}` : '')
  );
}

/**
 * Per-matchUp rules.
 *
 * WINNING_SIDE_DOMAIN guards against arithmetic slips rather than logic errors: several
 * sites derive a side as `2 - drawPositions.indexOf(x)` or `3 - walkoverWinningSide`, both of
 * which yield 3 or -1 when the index lookup misses. Nothing downstream rejects those values.
 */
function matchUpInvariants(matchUp: any): InvariantViolation[] {
  const violations: InvariantViolation[] = [];
  const { matchUpStatus, matchUpId, winningSide, score } = matchUp;
  const record = (rule: string, detail: string) => violations.push({ rule, matchUpId, detail });

  // Provenance must not outlive the exit it describes — but an emptied `matchUpStatusCodes` is NOT
  // sufficient evidence that the exit is gone.
  //
  // This rule originally read "codes and provenance live and die together", which #4823 showed to be
  // too strict: `attemptToModifyScore` coerces an absent `matchUpStatusCodes` to `[]`, so `[]` means
  // either "blank them" or "the caller supplied none". A matchUp can therefore be an exit still, with
  // provenance that legitimately stands, and an empty codes array. Measured there: 63 clears, 51 of
  // them leaving the matchUp still an exit.
  //
  // The residue this exists to catch is the OTHER case — a matchUp that is no longer an exit at all,
  // still carrying a reason for one. `isAnyExit`, not `isExit`, because the double exits are
  // precisely the statuses that stamp provenance.
  const codes = matchUp.matchUpStatusCodes;
  const provenance = matchUp.sideExitProvenance;
  const stillAnExit = isAnyExit(matchUpStatus);
  if (provenance && Object.keys(provenance).length && Array.isArray(codes) && !codes.length && !stillAnExit) {
    record(
      'PROVENANCE_OUTLIVES_EXIT',
      `sideExitProvenance ${JSON.stringify(provenance)} survives on a matchUp that is no longer an exit ` +
        `(matchUpStatus ${matchUpStatus}), with matchUpStatusCodes emptied`,
    );
  }

  if (winningSide !== undefined && winningSide !== null && ![1, 2].includes(winningSide)) {
    record('WINNING_SIDE_DOMAIN', `winningSide is ${JSON.stringify(winningSide)}, expected 1, 2 or absent`);
  }

  // setMatchUpState rejects `BYE` + winningSide from a caller as INCOMPATIBLE_MATCHUP_STATUS;
  // a propagation path must not write what the validator forbids.
  if (matchUpStatus === BYE && winningSide) {
    record('BYE_WITH_WINNING_SIDE', `BYE carries winningSide ${winningSide}`);
  }

  if (matchUpStatus === BYE && hasScoreValue(score)) {
    record('BYE_WITH_SCORE', `BYE carries a score: ${JSON.stringify(score)}`);
  }

  /**
   * A BYE cannot WIN. It is not a competitor; there is nobody there to advance.
   *
   * The two rules above read the matchUp's STATUS; this one reads which SIDE the result was awarded
   * to, and that is the whole difference. A matchUp relabelled COMPLETED with a BYE standing on the
   * WINNING side is rated clean by every status-only rule, and by `getDrawInconsistencies` too —
   * which is why the census never scored it and it survived this long.
   *
   * Measured shape: flipping FMLC/13 `Main|2|3` left `Consolation|2|3` COMPLETED with winningSide 1
   * over sides `[BYE, participant]`, and the BYE then advanced and "won" `Consolation|3|2` as well.
   *
   * ## Why the winning side and not merely the presence of a BYE
   *
   * The wider rule — ANY result on a matchUp with a BYE side — was measured first and is WRONG. It
   * fired 53 times across 8 draw types on both arms, and the great majority are the legitimate
   * inverse: the PARTICIPANT is the winning side and the BYE is the opponent, which is what a
   * propagated exit against an emptied position looks like. Reporting those would have buried the 4
   * real ones and made the rule read as noise. Narrowed to the awarded side, it reports exactly the
   * state that cannot be true.
   *
   * Scoped to sides that carry a real drawPosition. An empty feed slot awaiting an arrival is not a
   * BYE, and a `sides` entry with neither is not evidence of one.
   */
  // Every BYE side is checked, so a BYE on each side cannot hide an award to the second one.
  const byeSides = (matchUp.sides ?? []).filter((side: any) => side?.bye && typeof side?.drawPosition === 'number');
  const byeSide = byeSides[0];
  const wonByeSide = byeSides.find((side: any) => winningSide === side.sideNumber);
  if (wonByeSide) {
    record(
      'BYE_WON',
      `matchUpStatus ${matchUpStatus} awards winningSide ${winningSide} to side ${wonByeSide.sideNumber}, ` +
        `which is a BYE (drawPosition ${wonByeSide.drawPosition})`,
    );
  }

  /**
   * A matchUp with a BYE side is a BYE (`progressExitStatus` RULE 1): its participant advances through it. One standing
   * at TO_BE_PLAYED reads as a fixture to be scheduled against nobody, and it never occurs.
   * None of the BYE rules above saw it, because each reads a matchUp that IS a `BYE`, and this one has stopped
   * being one. Measured before the fix on sched-w1 (both arms, 18,000 steps): 4 seeds, every one a clear accepted on a
   * BYE matchUp; sched-w2: 0. `clearsABye` now leaves a BYE the BYE it is.
   *
   * Not the lines of a TEAM dual: a BYE dual's lines are generated at TO_BE_PLAYED with the dual's BYE side, which is how
   * a dual that is never played is represented, and they stay so (the lines are left as they
   * are). The dual itself is the BYE.
   */
  if (byeSide && !matchUp.collectionId && (!matchUpStatus || matchUpStatus === TO_BE_PLAYED)) {
    record(
      'TO_BE_PLAYED_BESIDE_BYE',
      `matchUpStatus ${matchUpStatus ?? 'absent'} with side ${byeSide.sideNumber} a BYE (drawPosition ${byeSide.drawPosition})`,
    );
  }

  const emptyWinningSide = winningSideHoldsNobody(matchUp);
  if (emptyWinningSide) {
    record('WINNING_SIDE_EMPTY', emptyWinningSide);
  }

  // A double exit has no winner by definition — neither side advances.
  if (DOUBLE_EXITS.includes(matchUpStatus) && winningSide) {
    record('DOUBLE_EXIT_WITH_WINNING_SIDE', `${matchUpStatus} carries winningSide ${winningSide}`);
  }

  /**
   * An UNDECIDED matchUp has no winner. Nothing has happened in it yet.
   *
   * This is the residue rule for a COLLAPSE: when a participant is withdrawn from a matchUp the
   * status falls back to TO_BE_PLAYED, and a `winningSide` left standing describes a result over
   * participants who are no longer both there. `removeSubsequentRoundsParticipant` cleared the
   * winningSide only for exit statuses, so every non-exit collapse kept one — measured as
   * `Consolation|4|1` TO_BE_PLAYED with winningSide 1 over sides `[null, participant]`.
   *
   * `BYE` has its own rule above; this one covers TO_BE_PLAYED and an absent status.
   */
  if ((!matchUpStatus || matchUpStatus === TO_BE_PLAYED) && winningSide) {
    record(
      'UNDECIDED_WITH_WINNING_SIDE',
      `matchUpStatus ${matchUpStatus ?? 'absent'} carries winningSide ${winningSide}`,
    );
  }

  if ((!matchUpStatus || matchUpStatus === TO_BE_PLAYED) && hasScoreValue(score)) {
    record(
      'UNDECIDED_WITH_SCORE',
      `matchUpStatus ${matchUpStatus ?? 'absent'} carries a score: ${JSON.stringify(score)}`,
    );
  }

  if (matchUpStatus === COMPLETED && !winningSide) {
    record('COMPLETED_WITHOUT_WINNING_SIDE', 'COMPLETED with no winningSide');
  }

  // matchUpStatusCodes are position-dependent: index 0 maps to side 1, index 1 to side 2
  // (progressExitStatus.ts). A third entry cannot be mapped to a side at all.
  if (Array.isArray(matchUp.matchUpStatusCodes) && matchUp.matchUpStatusCodes.length > 2) {
    record(
      'STATUS_CODES_OVER_TWO_SIDES',
      `matchUpStatusCodes has ${matchUp.matchUpStatusCodes.length} entries: ${JSON.stringify(matchUp.matchUpStatusCodes)}`,
    );
  }

  return violations;
}

/** LUCKY_DRAW and ADAPTIVE, stated over the drawType strings so the harness stays version-independent */
const LUCKY_BASED_DRAW_TYPES: DrawDefinition['drawType'][] = ['LUCKY_DRAW', 'ADAPTIVE'];

/**
 * A SEAT `luckyDrawAdvancement` CREATED. Advancing a lucky-based round gives each advancing participant a fresh
 * drawPosition, numbered above every existing one, in the next round's matchUps, beside the seat they already hold. A
 * lucky loser's new seat carries a `luckyAdvancement` extension naming the round it came from; a winner's carries
 * nothing, so the seat is read from the draw: the earlier seat's last matchUp, in round r, is decided and the participant
 * advanced from it (won it, or is the lucky loser that extension names), and the later seat first plays in round r + 1
 * (and on from there: a round that is not a pre-feed round advances its winners in the seat they hold).
 * A participant is never exempt alone: any other second seat is reported.
 */
function isAdvancementSeat({
  structureMatchUps,
  participantId,
  earlier,
  later,
}: {
  structureMatchUps: HydratedMatchUp[];
  earlier: PositionAssignment;
  later: PositionAssignment;
  participantId: string;
}): boolean {
  const matchUpsAt = (drawPosition: number) =>
    structureMatchUps.filter((matchUp) => matchUp.drawPositions?.includes(drawPosition));
  const roundOf = (matchUp: HydratedMatchUp) => matchUp.roundNumber ?? 0;
  const earlierMatchUps = matchUpsAt(earlier.drawPosition);
  const laterMatchUps = matchUpsAt(later.drawPosition);
  if (!earlierMatchUps.length || !laterMatchUps.length || later.drawPosition <= earlier.drawPosition) return false;
  const fromRound = Math.max(...earlierMatchUps.map(roundOf));
  if (Math.min(...laterMatchUps.map(roundOf)) !== fromRound + 1) return false;
  const source = earlierMatchUps.find((matchUp) => roundOf(matchUp) === fromRound);
  if (!source?.winningSide) return false;
  const won = source.sides?.find((side) => side.sideNumber === source.winningSide)?.participantId === participantId;
  const luckyLoser = later.extensions?.some(
    (extension) =>
      extension.name === 'luckyAdvancement' &&
      (extension.value as { fromRoundNumber?: number } | undefined)?.fromRoundNumber === fromRound,
  );
  return won || !!luckyLoser;
}

/**
 * Per-structure rules over positionAssignments.
 *
 * PARTICIPANT_DUPLICATED_IN_STRUCTURE is the residue signature of an advancement that ran
 * twice — the shape a non-idempotent cascade leaves behind. In a lucky-based draw the seats
 * `luckyDrawAdvancement` creates are not duplicates (`isAdvancementSeat`).
 */
function structureInvariants(
  structure: any,
  { luckyBased, matchUps }: { luckyBased: boolean; matchUps?: HydratedMatchUp[] },
): InvariantViolation[] {
  const violations: InvariantViolation[] = [];
  const { positionAssignments, structureId } = structure;
  const seen = new Map<string, number>();
  const structureMatchUps = (matchUps ?? []).filter((matchUp) => matchUp.structureId === structureId);
  const latest = new Map<string, PositionAssignment>();

  for (const assignment of [...(positionAssignments ?? [])].sort((a, b) => a.drawPosition - b.drawPosition)) {
    const { participantId, drawPosition } = assignment;
    if (!participantId) continue;
    const earlier = latest.get(participantId);
    latest.set(participantId, assignment);
    if (earlier && luckyBased && isAdvancementSeat({ earlier, later: assignment, participantId, structureMatchUps })) {
      seen.set(participantId, drawPosition);
      continue;
    }
    if (seen.has(participantId)) {
      violations.push({
        rule: 'PARTICIPANT_DUPLICATED_IN_STRUCTURE',
        structureId,
        detail: `participant ${participantId.slice(0, 8)} occupies drawPositions ${seen.get(participantId)} and ${drawPosition}`,
      });
    }
    seen.set(participantId, drawPosition);
  }

  // A participant cannot simultaneously be a BYE.
  for (const assignment of positionAssignments ?? []) {
    if (assignment.participantId && assignment.bye) {
      violations.push({
        rule: 'BYE_POSITION_WITH_PARTICIPANT',
        structureId,
        detail: `drawPosition ${assignment.drawPosition} is both a BYE and assigned to ${assignment.participantId.slice(0, 8)}`,
      });
    }
  }

  return violations;
}

function collectStructures(structures: any[], collected: any[]): void {
  for (const structure of structures ?? []) {
    collected.push(structure);
    if (structure.structures?.length) collectStructures(structure.structures, collected);
  }
}

/**
 * @param matchUps - inContext matchUps for the draw
 * @param drawDefinition - the draw whose structures supply positionAssignments
 */
export function getInvariantViolations({
  matchUps,
  drawDefinition,
}: {
  matchUps?: HydratedMatchUp[];
  drawDefinition?: Partial<Pick<DrawDefinition, 'structures' | 'drawType'>>;
}): InvariantViolation[] {
  const violations: InvariantViolation[] = [];

  for (const matchUp of matchUps ?? []) violations.push(...matchUpInvariants(matchUp));

  const structures: any[] = [];
  collectStructures(drawDefinition?.structures ?? [], structures);
  const luckyBased = LUCKY_BASED_DRAW_TYPES.includes(drawDefinition?.drawType);
  for (const structure of structures) violations.push(...structureInvariants(structure, { luckyBased, matchUps }));

  return violations;
}

export function describeViolations(violations: InvariantViolation[]): string {
  return violations
    .map((violation) => {
      const anchor = violation.matchUpId?.slice(0, 8) ?? violation.structureId?.slice(0, 8) ?? '-';
      return `${violation.rule} [${anchor}] ${violation.detail}`;
    })
    .join('\n');
}
