import { getStructureInconsistencies } from '@Query/drawDefinition/getStructureInconsistencies';
import { positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { finalize, hasErrorSeverity, Inconsistency } from '@Query/integrity/inconsistency';
import { isLinkObject, isMalformedRoundLink } from '@Query/drawDefinition/malformedLinks';
import { findReservationSeats } from '@Query/drawDefinition/consolationReservations';
import { isPropagatedExit } from '@Helpers/drawTopology/sideExitProvenance';
import { isLuckyBasedDraw } from '@Query/drawDefinition/isLuckyBasedDraw';
import { isFedLoserEligible } from '@Query/matchUp/isFedLoserEligible';
import { traversesByRound } from '@Helpers/drawTopology/linkTraversal';
import { getTargetMatchUp } from '@Query/matchUps/getTargetMatchUp';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';

// constants and types
import { DrawDefinition, DrawLink, Event, Structure, Tournament } from '@Types/tournamentTypes';
import { FIRST_MATCHUP, LOSER, QUALIFYING, WINNER } from '@Constants/drawDefinitionConstants';
import { MISSING_DRAW_DEFINITION } from '@Constants/errorConditionConstants';
import { MatchUpsMap, ResultType } from '@Types/factoryTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import { SUCCESS } from '@Constants/resultConstants';

// getDrawInconsistencies is the DRAW layer of the integrity hierarchy. It fans out to
// getStructureInconsistencies (which already visits every structure of the draw) and adds the
// checks that are only visible with the whole draw in view: the integrity of the cross-structure
// LINKS. Structure-scoped issues keep their STRUCTURE scope as they pass through; the link checks
// are DRAW scoped. Every returned inconsistency is stamped with drawId + a fingerprint by
// `finalize`.
//
//  - DANGLING_LINK: a link whose source or target structureId is not a structure in this draw —
//    progression can never resolve, and inContext derivation itself throws on such a draw, so it is
//    detected structurally BEFORE fan-out. (error)
//  - LINK_MISSING_SOURCE_ROUND: a link that traverses by round (a WINNER/LOSER link out of an
//    elimination structure) with no source.roundNumber; the engine cannot determine which round feeds
//    the target (getTargetLink treats this as INVALID_VALUES). (error) A link out of a round robin that
//    names finishingPositions traverses by finishing position, labelled POSITION or WINNER, and needs no
//    round (linkTraversal.ts): it is never reported here.
//  - INVALID_LINK: an entry of `links` that is not an object (null, a string, an array). Every reader
//    that dereferences it throws, so it is reported here and the rest of the scan reads the draw
//    WITHOUT it: the other findings are still made. (error)
//
//  The link predicates are `isLinkObject` / `isMalformedRoundLink` (malformedLinks.ts), shared with
//  the readers and with `repairMalformedLinks`, which repairs or removes every link reported here.
//  - SCAN_ERROR: structure-level derivation threw on this draw (corrupt state the leaf could not
//    read). Surfaced rather than allowed to crash the scan. (error)
//  - DROPPED_PROGRESSION: a LOSER- or WINNER-linked source matchUp whose feeding participant is
//    ELIGIBLE to feed the target structure but does not appear anywhere in that structure's
//    positionAssignments. The `direction` field records LOSER vs WINNER. (error)
//  - INELIGIBLE_PROGRESSION: the mirror of the above — a participant who is NOT eligible to feed the
//    target structure yet appears in its positionAssignments. Only a FIRST_MATCHUP loser link can
//    produce this, because `isFedLoserEligible` returns true unconditionally for every other link.
//    (error)
//  - CONSOLATION_RESERVATION_MISMATCH: a consolation seat fed over a FIRST_MATCHUP link whose
//    reservation disagrees with the feeding round. Once both first-round feeders of an undecided
//    matchUp hold a scored win, whoever loses it cannot enter the consolation, so its fed seat is
//    reserved with a propagated BYE (`byeFromPropagation`). `expected: 'BYE'` — the reservation is
//    owed and the seat holds no BYE; `expected: 'OPEN'` — the seat holds a propagated BYE that is no
//    longer owed (a correction took a feeder's scored win back). structureId / matchUpId name the
//    feeding matchUp; targetStructureId / targetDrawPosition / targetMatchUpId name the seat. The
//    rule is the settle pass's own (`findReservationSeats`, consolationReservations.ts, the detector
//    `reconcileConsolationReservations` runs on), so the report and the repair cannot diverge; the
//    engine re-settles the seat on every result write, so it is a record the engine did not write (an
//    import, an older record, a hand edit) that carries one; a write that is not a result can too
//    (resetDrawDefinition leaves the reservation BYEs standing). Report only: nothing is repaired.
//    Only a draw with a FIRST_MATCHUP link does any work for it. (warning) A warning because the draw is
//    recoverable as it stands — the next result written to it settles the seat — and so that `valid`
//    (no ERROR finding), which callers gate on, reads every existing record exactly as before.
//
// The scan was ABSENCE-ONLY until 2026-09-14, and the gap was not academic. `swapWinnerLoser` wrote
// the new loser of a flipped result into the consolation without asking whether the feed rule admits
// them; the resulting draw held a participant with a scored win in a FIRST_MATCH consolation, on the
// losing side of a walkover played before they were ever in that matchUp — and this function rated it
// clean, because nothing here looked for a participant who should NOT be there. A check that can only
// report one direction of a two-directional rule is half an instrument.
//
// Eligibility is what makes DROPPED_PROGRESSION sound — the LINK alone over-approximates feeding.
// LOSER: a FIRST_MATCH_LOSER_CONSOLATION round-2 link exists but feeds only players whose first match
// was round 2 (zero prior scored wins); we reuse isFedLoserEligible, which shares getDrawPositionWinCount
// with directLoser (the mutation path) so check and engine cannot diverge. WINNER: directWinner places
// the winner into any open target position UNCONDITIONALLY (verified — 0 absent across many completed
// double-elimination draws), so no predicate is needed; the sole exception is a QUALIFYING source, whose
// winners are placed by a separate deferred qualifier mutation and are therefore not asserted here.
// Qualifier-slot resolution (qualifying → main) is the remaining deferred sub-phase. See
// planning/DATA_INTEGRITY_HIERARCHY_AND_ALERTING.md.
export const DANGLING_LINK = 'DANGLING_LINK';
export const LINK_MISSING_SOURCE_ROUND = 'LINK_MISSING_SOURCE_ROUND';
export const INVALID_LINK = 'INVALID_LINK';
export const SCAN_ERROR = 'SCAN_ERROR';
export const DROPPED_PROGRESSION = 'DROPPED_PROGRESSION';
export const INELIGIBLE_PROGRESSION = 'INELIGIBLE_PROGRESSION';
export const CONSOLATION_RESERVATION_MISMATCH = 'CONSOLATION_RESERVATION_MISMATCH';

type GetDrawInconsistenciesArgs = {
  drawDefinition: DrawDefinition;
  tournamentRecord?: Tournament;
  matchUpsMap?: MatchUpsMap;
  drawId?: string;
  event?: Event;
};

// Flatten the structure tree — round-robin CONTAINER nodes hold their groups in `structures[]`.
function collectStructures(structures: Structure[] | undefined, collected: Structure[]): void {
  for (const structure of structures ?? []) {
    collected.push(structure);
    if (structuresOf(structure)?.length) collectStructures(structuresOf(structure), collected);
  }
}

function getLinkInconsistencies(drawDefinition: DrawDefinition, structureIds: Set<string>): Partial<Inconsistency>[] {
  const inconsistencies: Partial<Inconsistency>[] = [];
  for (const [linkIndex, link] of (drawDefinition.links ?? []).entries()) {
    if (!isLinkObject(link)) {
      inconsistencies.push({
        issueType: INVALID_LINK,
        message: `links[${linkIndex}] is not a link (${link === null ? 'null' : typeof link})`,
        severity: 'error',
        linkIndex,
      });
      continue;
    }
    const sourceStructureId = link.source?.structureId;
    const targetStructureId = link.target?.structureId;
    const missing = [
      !sourceStructureId || !structureIds.has(sourceStructureId) ? 'source' : undefined,
      !targetStructureId || !structureIds.has(targetStructureId) ? 'target' : undefined,
    ].filter(Boolean);
    const base = { linkType: link.linkType, sourceStructureId, targetStructureId };

    if (missing.length) {
      inconsistencies.push({
        ...base,
        issueType: DANGLING_LINK,
        message: `link references ${missing.join(' and ')} structure(s) not present in the draw`,
        severity: 'error',
        // structureId identifies the issue for fingerprinting when one side is absent
        structureId: sourceStructureId ?? targetStructureId,
      });
    } else if (isMalformedRoundLink(link, drawDefinition)) {
      inconsistencies.push({
        ...base,
        issueType: LINK_MISSING_SOURCE_ROUND,
        message: `${link.linkType} link is missing the required source.roundNumber`,
        severity: 'error',
        structureId: sourceStructureId,
      });
    }
  }
  return inconsistencies;
}

// The leaf derives inContext matchUps, which throws on certain corrupt state. An integrity scan
// must report rather than crash, so failures become a SCAN_ERROR inconsistency.
function scanStructures(params: GetDrawInconsistenciesArgs): Partial<Inconsistency>[] {
  try {
    return getStructureInconsistencies(params).inconsistencies ?? [];
  } catch (err: any) {
    return [
      { issueType: SCAN_ERROR, message: `structure scan failed: ${err?.message ?? String(err)}`, severity: 'error' },
    ];
  }
}

// inContext derivation can throw on corrupt state (the same reason scanStructures is wrapped). The
// progression check must never crash the scan; on failure it yields no matchUps (the underlying throw
// is already reported as SCAN_ERROR by scanStructures, so progression is simply skipped).
function safeInContextMatchUps(
  drawDefinition: DrawDefinition,
  matchUpsMap: MatchUpsMap | undefined,
): HydratedMatchUp[] {
  try {
    return getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap }).matchUps ?? [];
  } catch {
    return [];
  }
}

// For a single LOSER or WINNER link, flag every source-round participant that is ELIGIBLE to feed the
// target yet is absent from the target structure's positionAssignments. LOSER-link eligibility uses the
// engine's own predicate (isFedLoserEligible — a FIRST_MATCHUP loser feeds only with zero prior wins);
// WINNER-link feeds are UNCONDITIONAL (directWinner places the winner into any open target position),
// EXCEPT from a QUALIFYING source, where placement is a separate deferred mutation (qualifier slots) and
// so is not asserted here.
function droppedProgressionForLink(
  link: DrawLink,
  sourceStructure: Structure | undefined,
  sourceStructureMatchUps: HydratedMatchUp[],
  targetStructure: Structure,
  feedsDisabledPosition: (matchUp: HydratedMatchUp) => boolean = () => false,
  awaitsLuckyAdvancement: (matchUp: HydratedMatchUp, participantId: string) => boolean = () => false,
): Partial<Inconsistency>[] {
  const isLoserLink = link.linkType === LOSER;
  if (!isLoserLink && sourceStructure?.stage === QUALIFYING) return []; // qualifier placement is deferred (B2b)

  const targetParticipantIds = new Set(
    (positionAssignmentsOf(targetStructure) ?? []).map((assignment) => assignment.participantId).filter(Boolean),
  );
  const roundMatchUps = sourceStructureMatchUps.filter(
    (matchUp) =>
      !matchUp.collectionId &&
      matchUp.winningSide &&
      (!link.source?.roundNumber || matchUp.roundNumber === link.source.roundNumber),
  );

  const inconsistencies: Partial<Inconsistency>[] = [];
  for (const matchUp of roundMatchUps) {
    if (isPropagatedExit({ matchUp })) continue;
    const loserSideNumber = matchUp.winningSide === 1 ? 2 : 1;
    const sideNumber = isLoserLink ? loserSideNumber : matchUp.winningSide;
    const side = (matchUp.sides ?? []).find((candidate) => candidate.sideNumber === sideNumber);
    const participantId = side?.participantId;
    if (!participantId || side?.bye || typeof side?.drawPosition !== 'number') continue;

    const eligible = isLoserLink
      ? isFedLoserEligible({
          sourceMatchUps: sourceStructureMatchUps,
          loserDrawPosition: side.drawPosition,
          loserTargetLink: link,
        })
      : true;
    const absent = eligible && !targetParticipantIds.has(participantId);
    if (absent && !feedsDisabledPosition(matchUp) && !(isLoserLink && awaitsLuckyAdvancement(matchUp, participantId))) {
      inconsistencies.push({
        issueType: DROPPED_PROGRESSION,
        message: `a ${isLoserLink ? 'loser' : 'winner'} eligible to feed the linked target structure is absent from it`,
        severity: 'error',
        direction: isLoserLink ? LOSER : WINNER,
        structureId: link.source?.structureId,
        matchUpId: matchUp.matchUpId,
        targetStructureId: targetStructure.structureId,
        participantId,
      });
    }

    /**
     * The mirror: present although the feed rule excludes them.
     *
     * Only reachable for a `FIRST_MATCHUP` loser link — `isFedLoserEligible` returns true for every
     * other link, so `!eligible` cannot arise elsewhere and the branch needs no further scoping.
     *
     * Presence is unambiguous here, not merely likely. A FIRST_MATCHUP link feeds round 2, and a
     * round-2 loser is ineligible precisely BECAUSE they won in round 1 — which is the same reason
     * they cannot have arrived through the round-1 loser link into the same structure. So there is
     * no other route by which this participant could legitimately be in the target.
     */
    if (!eligible && targetParticipantIds.has(participantId)) {
      inconsistencies.push({
        issueType: INELIGIBLE_PROGRESSION,
        message: 'a loser the feed rule excludes is present in the linked target structure',
        severity: 'error',
        direction: LOSER,
        structureId: link.source?.structureId,
        matchUpId: matchUp.matchUpId,
        targetStructureId: targetStructure.structureId,
        participantId,
      });
    }
  }
  return inconsistencies;
}

// DROPPED_PROGRESSION — reuse the engine's own feed logic to verify eligible losers (and unconditionally
// fed winners) landed in their linked target structure. Empty inContext matchUps (e.g. when a dangling
// link suppressed the scan) yield no source matchUps and therefore no findings.
function getProgressionInconsistencies(
  drawDefinition: DrawDefinition,
  inContextDrawMatchUps: HydratedMatchUp[],
  structureById: Map<string, Structure>,
): Partial<Inconsistency>[] {
  // only links that traverse by round carry winners or losers match by match; a round robin's link (by finishing
  // position, labelled POSITION or WINNER) has no round matchUps to check progression against
  const progressionLinks = (drawDefinition.links ?? []).filter(
    (link) => isLinkObject(link) && traversesByRound(link, drawDefinition),
  );
  return progressionLinks.flatMap((link) => {
    const sourceStructureId = link.source?.structureId;
    const targetStructure = structureById.get(link.target?.structureId);
    if (!sourceStructureId || !targetStructure) return []; // dangling links reported separately
    const sourceStructure = structureById.get(sourceStructureId);
    const sourceStructureMatchUps = inContextDrawMatchUps.filter(
      (matchUp) => matchUp.structureId === sourceStructureId,
    );
    // A target position whose links are DISABLED was overridden on purpose: an operator removed the fed participant
    // and seated a BYE (removeDrawPositionAssignment with replaceWithBye), and the engine then feeds nobody there —
    // a loser who declined a consolation is recorded exactly so. Absent from the target, that participant was not
    // dropped; the engine's own lookup (getTargetMatchUp) says the position is disabled, so the scan asks it too.
    // Found 2026-11-06: the engine's own replaceWithBye produced a state this scan refused.
    const feedsDisabledPosition = (matchUp: HydratedMatchUp) => {
      const sourceRoundMatchUpCount = sourceStructureMatchUps.filter(
        (candidate) => !candidate.collectionId && candidate.roundNumber === matchUp.roundNumber,
      ).length;
      const target = getTargetMatchUp({
        sourceRoundPosition: matchUp.roundPosition,
        sourceRoundMatchUpCount,
        inContextDrawMatchUps,
        drawDefinition,
        targetLink: link,
      }) as { disabledDrawPosition?: number };
      return !!target.disabledDrawPosition;
    };
    // A LUCKY-BASED DRAW'S ROUND OF ODD SIZE SENDS NOBODY ON BY ITS RESULTS (`directParticipants`, `checkIsPreFeedRound`):
    // its winners and its losers wait for `luckyDrawAdvancement`, which sends the winners and the lucky loser(s) chosen
    // on in the SOURCE structure, and places in the linked structure only the losers it discards. So a loser of such a
    // round is absent from the target, and not dropped, while the round has sent nobody on, and for good where they
    // went on as a lucky loser. A loser the advancement discarded and did not place is still reported. Found
    // 2026-11-17: ADAPTIVE 12, played with no double exit, reported every loser of its rounds of three.
    const luckyBased = isLuckyBasedDraw(drawDefinition.drawType);
    const roundOf = (roundNumber?: number) =>
      sourceStructureMatchUps.filter((candidate) => !candidate.collectionId && candidate.roundNumber === roundNumber);
    const awaitsLuckyAdvancement = (matchUp: HydratedMatchUp, participantId: string) => {
      if (!luckyBased || !matchUp.roundNumber || roundOf(matchUp.roundNumber).length % 2 === 0) return false;
      const nextRound = roundOf(matchUp.roundNumber + 1);
      if (!nextRound.length) return false;
      const sentOn = new Set(
        nextRound.flatMap((candidate) => (candidate.sides ?? []).map((side) => side.participantId)).filter(Boolean),
      );
      return !sentOn.size || sentOn.has(participantId);
    };
    return droppedProgressionForLink(
      link,
      sourceStructure,
      sourceStructureMatchUps,
      targetStructure,
      feedsDisabledPosition,
      awaitsLuckyAdvancement,
    );
  });
}

// CONSOLATION_RESERVATION_MISMATCH — the settle pass's own detector, asked of the stored draw. A draw with no
// FIRST_MATCHUP link returns before anything is built. Like the other checks, it never crashes the scan.
function getReservationInconsistencies(
  drawDefinition: DrawDefinition,
  inContextDrawMatchUps: HydratedMatchUp[],
  matchUpsMap: MatchUpsMap | undefined,
): Partial<Inconsistency>[] {
  if (!inContextDrawMatchUps.length) return [];
  if (!(drawDefinition.links ?? []).some((link) => link.linkCondition === FIRST_MATCHUP)) return [];
  try {
    const seats = findReservationSeats({
      matchUpsMap: matchUpsMap ?? getMatchUpsMap({ drawDefinition }),
      inContextDrawMatchUps,
      drawDefinition,
    });
    return seats.map(({ key: _key, expected, ...seat }) => ({
      ...seat,
      issueType: CONSOLATION_RESERVATION_MISMATCH,
      message:
        expected === 'BYE'
          ? 'a consolation seat fed over a FIRST_MATCHUP link is owed a reservation BYE and holds none'
          : 'a consolation seat fed over a FIRST_MATCHUP link holds a reservation BYE that is no longer owed',
      severity: 'warning',
      expected,
    }));
  } catch {
    return [];
  }
}

function withoutInvalidLinks(drawDefinition: DrawDefinition): DrawDefinition {
  const links: unknown[] | undefined = drawDefinition.links;
  if (!Array.isArray(links) || links.every(isLinkObject)) return drawDefinition;
  return { ...drawDefinition, links: links.filter(isLinkObject) };
}

export function getDrawInconsistencies(
  params: GetDrawInconsistenciesArgs,
): ResultType & { valid?: boolean; inconsistencies?: Inconsistency[] } {
  const { tournamentRecord, matchUpsMap, event } = params;
  if (!params.drawDefinition) return { error: MISSING_DRAW_DEFINITION };
  // an entry that is not a link is reported by getLinkInconsistencies; everything else reads the draw without it
  const drawDefinition = withoutInvalidLinks(params.drawDefinition);
  const drawId = params.drawId ?? drawDefinition.drawId;

  const allStructures: Structure[] = [];
  collectStructures(drawDefinition.structures, allStructures);
  const structureIds = new Set(allStructures.map((structure) => structure.structureId));
  const structureById = new Map(allStructures.map((structure) => [structure.structureId, structure]));

  const linkInconsistencies = getLinkInconsistencies(params.drawDefinition, structureIds);

  // A dangling link crashes inContext derivation (getExitProfile dereferences the missing target
  // structure), so structure-level fan-out and progression checks are skipped when one is present —
  // the dangling link is the reported root cause. Otherwise fan out to the leaf and check progression.
  const hasDanglingLink = linkInconsistencies.some((inc) => inc.issueType === DANGLING_LINK);
  const structureInconsistencies = hasDanglingLink
    ? []
    : scanStructures({ drawDefinition, tournamentRecord, matchUpsMap, event });

  const inContextDrawMatchUps = hasDanglingLink ? [] : safeInContextMatchUps(drawDefinition, matchUpsMap);
  const progressionInconsistencies = getProgressionInconsistencies(
    drawDefinition,
    inContextDrawMatchUps,
    structureById,
  );

  const reservationInconsistencies = getReservationInconsistencies(drawDefinition, inContextDrawMatchUps, matchUpsMap);

  const combined = [
    ...structureInconsistencies,
    ...linkInconsistencies,
    ...progressionInconsistencies,
    ...reservationInconsistencies,
  ];
  const finalized = finalize(combined, { scope: 'DRAW', drawId });
  return { ...SUCCESS, valid: !hasErrorSeverity(finalized), inconsistencies: finalized };
}
