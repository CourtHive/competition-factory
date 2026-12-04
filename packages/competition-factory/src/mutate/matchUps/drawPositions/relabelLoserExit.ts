import { currentReceiptKey } from '@Query/matchUps/exitReceiptSides';
import { removeOnwardLoserPlacements } from '@Mutate/matchUps/drawPositions/removeOnwardLoserPlacements';
import { applyWithdrawnExits } from '@Mutate/matchUps/matchUpStatus/applyWithdrawnExits';
import { byeSeatsOwedTo } from '@Mutate/matchUps/matchUpStatus/feederSendsNobody';
import { clearDrawPosition } from '@Mutate/matchUps/drawPositions/positionClear';
import { modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { carriedExitStatus } from '@Helpers/drawTopology/sideExitProvenance';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { isAnyExit, isDoubleExit, isExit } from '@Validators/isExit';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { decorateResult } from '@Functions/global/decorateResult';
import { positionTargets } from '@Query/matchUp/positionTargets';
import {
  clearSideExitProvenance,
  setSideExitProvenance,
  withdrawProducedExits,
} from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import {
  releaseAdvancedDrawPositionAcrossLinks,
  releaseLinkedWinnerAdvancement,
} from './releaseLinkedWinnerAdvancement';

// constants and types
import { BYE, COMPLETED, DEFAULTED, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { MappedMatchUps, MatchUpsMap, ResultType } from '@Types/factoryTypes';
import { LOSER } from '@Constants/drawDefinitionConstants';
import { HydratedMatchUp } from '@Types/hydrated';
import {
  DrawDefinition,
  Event,
  MatchUp,
  MatchUpStatusUnion,
  SideExitProvenance,
  Tournament,
} from '@Types/tournamentTypes';

type RelabelArgs = {
  validExitToPropagate: boolean;
  sourceMatchUpStatus?: string;
  propagateExitStatus?: boolean;
  loserParticipantId?: string;
  sourceMatchUpId?: string;
  targetStructureId: string;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  matchUpsMap?: MatchUpsMap;
  event?: Event;
};

/**
 * A RELABEL: the source matchUp keeps its winner but changes what it says about the loser, after the
 * loser was already directed. Under exit propagation:
 *
 * - **to an exit** (a COMPLETED result re-entered as a WALKOVER or DEFAULTED): the exit is CARRIED to
 *   the matchUp the loser now stands in, as it would have been had the exit been entered first.
 *   Returned as `carry: true`; the caller hands it to the ordinary `progressExitStatus` cascade.
 * - **away from an exit** (a WALKOVER or DEFAULTED re-entered as COMPLETED): the exit this source
 *   carried there is WITHDRAWN, and an advancement it awarded is released.
 *
 * Neither applies where that matchUp already has a result of its own: a score, a decided status, or
 * (for the withdrawal) a walkover winner who has since played on. The loser then stays as they are.
 * A withdrawal is also attempted only where the matchUp still holds what this carry made it, alone or
 * CONVERGED with another exit, and not where a director recorded a result over it (see `onlyThisCarry`).
 * Withdrawn from a convergence, only this source's entry goes: the matchUp re-derives to the kept origin's
 * single exit, and `settleRederivedDoubleExits` (at the end of `setMatchUpStatus`) directs that exit's
 * carrier onward, replacing what the double exit produced.
 *
 * "Where the loser now stands" is the earliest matchUp of the target structure holding them that is
 * not a BYE: a loser fed opposite a BYE has already passed it, and their next opponent is there.
 */
export function relabelLoserExit(args: RelabelArgs): ResultType & { carry?: boolean } {
  const { propagateExitStatus, loserParticipantId, sourceMatchUpId, drawDefinition } = args;
  if (!propagateExitStatus || !loserParticipantId || !sourceMatchUpId) return {};

  const inContextDrawMatchUps = getAllDrawMatchUps({
    tournamentRecord: args.tournamentRecord,
    matchUpsMap: args.matchUpsMap,
    inContext: true,
    drawDefinition,
    event: args.event,
  }).matchUps;
  const standing = carriedPastStanding({
    standing: standingMatchUp(inContextDrawMatchUps, args.targetStructureId, loserParticipantId),
    matchUps: inContextDrawMatchUps,
    loserParticipantId,
    sourceMatchUpId,
  });
  const carriedHere = standing?.sideExitProvenance
    ? Object.values(standing.sideExitProvenance).some((entry) => entry?.sourceMatchUpId === sourceMatchUpId)
    : false;

  // a withdrawal whose carry STOPPED at a BYE-held matchUp — nothing of it reached where the loser now stands — is
  // withdrawn there (see `byeHeldCarries`); a carry relayed on past the BYE is the ordinary withdrawal's below, and
  // the entry it left on each BYE-held matchUp goes with it
  const byeHeld = args.validExitToPropagate
    ? []
    : byeHeldCarries(inContextDrawMatchUps, args.targetStructureId, loserParticipantId, sourceMatchUpId);
  if (!carriedHere) clearByeHeldCarries(args, byeHeld, loserParticipantId);
  // an exit re-entered as the other exit relabels the carry it left on a BYE-held matchUp, where the walk does not look
  if (args.validExitToPropagate) relabelByeHeldCarries(args, inContextDrawMatchUps, loserParticipantId);
  if (!standing) return {};

  // a walk that cannot read the draw's links refuses the relabel rather than reading as "not played on"
  let refused: ResultType | undefined;
  const withdrawable = () => {
    if (!carriedHere || !onlyThisCarry(standing, loserParticipantId, sourceMatchUpId)) return false;
    const onward = winnerPlayedOn(standing, inContextDrawMatchUps, drawDefinition);
    if (onward.error) {
      refused = onward;
      return false;
    }
    return !onward.playedOn && !loserPlayedOn(standing, inContextDrawMatchUps, drawDefinition, loserParticipantId);
  };
  const withdrawHere = () => {
    withdraw(args, standing);
    // the loser no longer lost there, so what losing there directed them to is not theirs either: a
    // structure fed from this one (COMPASS, OLYMPIC) already holds them, and their placement in it goes
    removeOnwardLoserPlacements({
      structureId: standing.structureId as string,
      tournamentRecord: args.tournamentRecord,
      participantId: loserParticipantId,
      matchUpsMap: args.matchUpsMap,
      drawDefinition,
    });
    withdrawOnward(args, standing);
  };

  if (args.validExitToPropagate) {
    if (!carriedHere) {
      // The loser arrived as a participant and WON an exit standing there (RULE 2), and now exits at the origin.
      // That win is the cascade's own award, not a result a director recorded, so it is taken back and the carry
      // proceeds: carried in, the exit converges with the one standing there, as it does when the exit is entered
      // first (census w2 9100377, MFIC 16/11 `Consolation|3|2`, a produced exit; the round trip F2 left open). The
      // same holds for an exit another loser CARRIED there (census s14 policy-off 20512801, COMPASS 16/13: `East|2|2`
      // relabelled from RETIRED to WALKOVER left its loser holding `North|1|1`, awarded `East|2|1`'s carried walkover).
      // A result the loser then EARNED onward stands, and the carry is refused as before.
      if (wonExitOnArrival(standing, loserParticipantId)) {
        const onward = winnerPlayedOn(standing, inContextDrawMatchUps, drawDefinition);
        if (onward.error) return onward;
        if (onward.playedOn) return {};
        unawardProducedExit(args, standing, loserParticipantId);
        return { carry: true };
      }
      return { carry: !hasResult(standing) };
    }
    // An exit re-entered as the OTHER exit, the winner unchanged (WALKOVER <-> DEFAULTED,
    // for a walkover or default recorded before the opponent arrives, which the director may change until
    // they do): the carry follows the label. Withdrawn and carried again, under the same guards as a
    // withdrawal; where the loser or the carry's winner has played on, the carry stands as it was.
    if (!relabelsTheCarry(standing, loserParticipantId, args.sourceMatchUpStatus) || !withdrawable())
      return refused ?? {};
    withdrawHere();
    return { carry: true };
  }
  if (withdrawable()) {
    withdrawHere();
    // relayed past a BYE that arrived after the loser did (`carryPastTheBye`): the BYE-held matchUp still records the
    // entry the loser brought, and it names an exit that is no longer carried (census 20030075)
    clearByeHeldCarries(args, byeHeld, loserParticipantId);
  }
  return refused ?? {};
}

/**
 * The loser stands as the WINNER of a single exit whose other side holds an exit carried or produced there, with no
 * carried exit of their own and no score: the award a participant arriving at an exit standing for their seat is given.
 */
function wonExitOnArrival(standing: HydratedMatchUp, loserParticipantId: string): boolean {
  if (!isExit(standing.matchUpStatus) || checkScoreHasValue({ score: standing.score })) return false;
  const loserSide = standing.sides?.find((side) => side?.participantId === loserParticipantId)?.sideNumber;
  if ((loserSide !== 1 && loserSide !== 2) || standing.winningSide !== loserSide) return false;
  const own = standing.sideExitProvenance?.[loserSide];
  const other = standing.sideExitProvenance?.[3 - loserSide];
  return !carriedExitStatus(own) && !!carriedExitStatus(other);
}

/**
 * Take back the award: the exit stands pending again, and the loser's advancement out of it is released,
 * round by round and across any winner link, as `releaseAdvancedDrawPosition` releases a position that stopped
 * winning. The carry that follows converges with the pending exit.
 */
function unawardProducedExit(args: RelabelArgs, standing: HydratedMatchUp, loserParticipantId: string) {
  const stored = args.matchUpsMap?.drawMatchUps?.find((matchUp: MatchUp) => matchUp.matchUpId === standing.matchUpId);
  const drawPosition = standing.sides?.find((side) => side?.participantId === loserParticipantId)?.drawPosition;
  if (!stored || !drawPosition || !standing.roundNumber) return;
  releaseAdvancedDrawPositionAcrossLinks({
    clearDrawPosition,
    structureId: standing.structureId as string,
    fromRoundNumber: standing.roundNumber + 1,
    tournamentRecord: args.tournamentRecord,
    drawDefinition: args.drawDefinition,
    matchUpsMap: args.matchUpsMap,
    occupantLeaving: true,
    event: args.event,
    drawPosition,
  });
  // ...AND ACROSS THE AWARD'S OWN WINNER LINK. The release above starts at the next round of this structure and asks a
  // link only for the rounds it released; an award in a structure's LAST round releases none, so its winner stayed where
  // the link had put them (census F2, DOUBLE_ELIMINATION 8/6, 20506968: Darwin won the Backdraw final by arriving at a
  // pending produced walkover and crossed into the Main final; relabelled from RETIRED to DEFAULTED, his carry converged
  // the Backdraw final, and he stayed in the Main final until a later correction was refused placing its real winner).
  releaseLinkedWinnerAdvancement({
    clearDrawPosition,
    participantId: loserParticipantId,
    tournamentRecord: args.tournamentRecord,
    structureId: standing.structureId as string,
    roundNumber: standing.roundNumber,
    drawDefinition: args.drawDefinition,
    matchUpsMap: args.matchUpsMap,
    event: args.event,
    drawPosition,
  });
  // an award over another participant's CARRIED exit sent that participant on as the matchUp's loser. The award stays
  // recorded, so the carry that follows converges the matchUp as a decided one, as when the exit is entered directly:
  // the double exit takes back what the award directed, its loser included (a double exit has no loser)
  const overCarrier = standing.sides?.some((side) => side?.participantId && side.participantId !== loserParticipantId);
  if (!overCarrier) delete stored.winningSide;
}

/** the loser's carried exit says WALKOVER where the source now says DEFAULTED, or the reverse */
function relabelsTheCarry(standing: HydratedMatchUp, loserParticipantId: string, sourceMatchUpStatus?: string) {
  if (sourceMatchUpStatus !== WALKOVER && sourceMatchUpStatus !== DEFAULTED) return false;
  const loserSide = standing.sides?.find((side) => side?.participantId === loserParticipantId)?.sideNumber;
  const carried =
    loserSide === 1 || loserSide === 2 ? standing.sideExitProvenance?.[loserSide]?.matchUpStatus : undefined;
  return (carried === WALKOVER || carried === DEFAULTED) && carried !== sourceMatchUpStatus;
}

/**
 * The matchUp's state is what this source's carried exit made it: that exit's status, awarded to the side
 * opposite the loser, or a double exit with no winner where it CONVERGED with an exit carried in on the other
 * side (withdrawing this origin re-derives the matchUp to the other, and the settle directs its winner).
 * Anything else is a result a director recorded over the carry.
 */
export function onlyThisCarry(standing: HydratedMatchUp, loserParticipantId: string, sourceMatchUpId: string): boolean {
  const loserSide = standing.sides?.find((side) => side?.participantId === loserParticipantId)?.sideNumber;
  if (loserSide !== 1 && loserSide !== 2) return false;
  const own = standing.sideExitProvenance?.[loserSide];
  const other = standing.sideExitProvenance?.[loserSide === 1 ? 2 : 1];
  if (own?.sourceMatchUpId !== sourceMatchUpId) return false;
  // converged: withdrawn whichever kind the kept exit is. CARRIED, and the settle replays the kept origin's carry;
  // PRODUCED by a double exit, and the settle replays that origin's production, which the relabelled loser, now a
  // participant standing opposite a pending produced exit, wins and advances out of (RULE 2; census w2 9100377, MFIC
  // 16/11 `Consolation|3|2`, which stood as a double exit until F2 was settled)
  if (carriedExitStatus(other)) return isDoubleExit(standing.matchUpStatus) && !standing.winningSide;
  // decided for the participant opposite, or PENDING: nobody opposite yet, the carry awaiting its arrival
  const opposite = loserSide === 1 ? 2 : 1;
  const awaited =
    !standing.winningSide && !standing.sides?.some((side) => side?.sideNumber === opposite && side.participantId);
  return standing.matchUpStatus === own.matchUpStatus && (standing.winningSide === opposite || awaited);
}

/**
 * Where a CARRIED-PAST loser's carry stands, on a record 7.x wrote. 7.x awarded an exit to the seat still awaiting its
 * participant at once; when that participant then arrived carrying an exit of their own over a result recorded below,
 * 7.x carried them past: they won the matchUp by the exit standing there and carried their own exit on from its winner
 * matchUp, writing nothing of theirs on the matchUp they passed. 8.x never writes that shape (an exit to an empty side
 * waits for the opponent), but it reads it: re-entering the origin as played withdraws the carry where it was written,
 * not in the earliest matchUp holding the loser, which records nothing from this source.
 */
function carriedPastStanding({
  loserParticipantId,
  sourceMatchUpId,
  standing,
  matchUps,
}: {
  matchUps: HydratedMatchUp[] | undefined;
  standing?: HydratedMatchUp;
  loserParticipantId: string;
  sourceMatchUpId: string;
}): HydratedMatchUp | undefined {
  if (!standing || !isExit(standing.matchUpStatus)) return standing;
  const loserSide = standing.sides?.find((side) => side?.participantId === loserParticipantId)?.sideNumber;
  // they won it by the exit standing there, and it records nothing from this source
  if (!loserSide || loserSide !== standing.winningSide) return standing;
  const recordsSource = Object.values(standing.sideExitProvenance ?? {}).some(
    (entry) => entry?.sourceMatchUpId === sourceMatchUpId,
  );
  if (recordsSource) return standing;
  const onward = (matchUps ?? []).find((matchUp) => matchUp.matchUpId === standing.winnerMatchUpId);
  const onwardSide = onward?.sides?.find((side) => side?.participantId === loserParticipantId)?.sideNumber;
  const entry = onwardSide ? onward?.sideExitProvenance?.[onwardSide] : undefined;
  return entry?.sourceMatchUpId === sourceMatchUpId && carriedExitStatus(entry) ? onward : standing;
}

export function standingMatchUp(matchUps: HydratedMatchUp[] | undefined, structureId: string, participantId: string) {
  return (matchUps ?? [])
    .filter(
      (matchUp) =>
        matchUp.structureId === structureId &&
        matchUp.matchUpStatus !== BYE &&
        matchUp.sides?.some((side) => side?.participantId === participantId),
    )
    .sort((a, b) => (a.roundNumber ?? 0) - (b.roundNumber ?? 0))[0];
}

/**
 * Every BYE-held matchUp of the target structure on whose loser side THIS source's carried exit is still recorded.
 *
 * `standingMatchUp` passes over a BYE, because a loser fed opposite a BYE has already gone through it. But a matchUp
 * can read BYE because a double exit elsewhere CLAIMED its other seat, and the loser's carried exit stays recorded on
 * their side of it. Census 20030075 (FEED_IN_CHAMPIONSHIP 8/5): `Main|1|3`'s walkover carried into
 * `Consolation|2|2`, which `Main|2|1`'s double default had made a BYE; relabelling `Main|1|3` as played looked past
 * it, found no carry one round on, and withdrew nothing. When the claim later went, the stale carry decided
 * `Consolation|2|2` as a WALKOVER whose winner never advanced, and `Consolation|3|1` stalled.
 *
 * EVERY one, not the first. A carry passing late BYEs is written on each matchUp it passes, so BYEs claiming two
 * consecutive rounds leave it recorded on two BYE-held matchUps. With `allowChangePropagation` off, FEED_IN_CHAMPIONSHIP 8/6
 * (20576342): `Main|1|3`'s walkover stood on `Consolation|2|2` and `Consolation|3|1`; relabelled as played, only
 * `2|2` was cleared, and the entry left on `3|1` later converged with another loser's own carry and stalled
 * `Consolation|4|1`. In 16/11 (20544709) the settle relayed the entry left on `Consolation|3|1` back onto
 * `Consolation|4|1`, which the withdrawal had just cleared.
 */
function byeHeldCarries(
  matchUps: HydratedMatchUp[] | undefined,
  structureId: string,
  participantId: string,
  sourceMatchUpId: string,
): HydratedMatchUp[] {
  return (matchUps ?? []).filter((matchUp) => {
    if (matchUp.structureId !== structureId || matchUp.matchUpStatus !== BYE) return false;
    const side = matchUp.sides?.find((candidate) => candidate?.participantId === participantId)?.sideNumber;
    const entry = side === 1 || side === 2 ? matchUp.sideExitProvenance?.[side] : undefined;
    return entry?.sourceMatchUpId === sourceMatchUpId && !!carriedExitStatus(entry);
  });
}

function clearByeHeldCarries(args: RelabelArgs, byeHeld: HydratedMatchUp[], loserParticipantId: string) {
  for (const matchUp of byeHeld) clearByeHeldCarry(args, matchUp, loserParticipantId);
}

/**
 * Remove the stale carry entry from the BYE-held matchUp, and nothing else. A BYE is never re-derived, and the loser has
 * already been through it, so a cascading withdrawal is wrong here: measured on census de 9301858
 * (DOUBLE_ELIMINATION 8/6, a structural BYE at `Backdraw|2|2`), `withdrawProducedExits` followed the chain on and
 * released the loser's own advancement out of `Backdraw|3|1`, leaving `Backdraw|4|1` awarded to an empty seat.
 */
function clearByeHeldCarry(args: RelabelArgs, byeHeld: HydratedMatchUp, loserParticipantId: string) {
  const stored = args.matchUpsMap?.drawMatchUps?.find((matchUp: MatchUp) => matchUp.matchUpId === byeHeld.matchUpId);
  const side = byeHeld.sides?.find((candidate) => candidate?.participantId === loserParticipantId)?.sideNumber;
  const provenance = stored?.sideExitProvenance;
  if (!stored || !provenance || (side !== 1 && side !== 2)) return;
  const key = currentReceiptKey(stored, byeHeld, args.drawDefinition, side);
  if (!key) return;
  const remaining: SideExitProvenance = { ...provenance };
  delete remaining[key];
  setSideExitProvenance({ matchUp: stored, provenance: remaining });
  if (!Object.keys(remaining).length) clearSideExitProvenance(stored);
  modifyMatchUpNotice({
    tournamentId: args.tournamentRecord?.tournamentId,
    drawDefinition: args.drawDefinition,
    context: 'relabelLoserExit',
    eventId: args.event?.eventId,
    event: args.event,
    matchUp: stored,
  });
}

/**
 * AN EXIT RE-ENTERED AS THE OTHER EXIT RELABELS THE CARRY IT LEFT ON A BYE-HELD MATCHUP (census Phase B, CURTIS_CONSOLATION
 * 8/6 policy-off 30009232).
 *
 * `standingMatchUp` passes over a BYE, so a carry that stopped on a matchUp a double exit elsewhere had made a BYE
 * (`byeHeldCarries`) is never the standing matchUp, and a WALKOVER <-> DEFAULTED re-entry found nothing to relabel:
 * `Main|2|1` walked over and then re-entered as a default left its loser's carry on `Play Off|1|1` reading WALKOVER,
 * and when `Main|1|3`'s double default was corrected to a played result, the BYE went and `Play Off|1|1` was decided by
 * the stale label, where every entry order of the standing results reaches DEFAULTED. A BYE-held matchUp is never
 * re-derived and its loser has already been through it, so only the entry's label changes: a direct carry's status and
 * the source status it records, both the label entered. Its BYE claims stay.
 */
function relabelByeHeldCarries(args: RelabelArgs, matchUps: HydratedMatchUp[] | undefined, loserParticipantId: string) {
  const entered = args.sourceMatchUpStatus;
  if (entered !== WALKOVER && entered !== DEFAULTED) return;
  const byeHeld = byeHeldCarries(matchUps, args.targetStructureId, loserParticipantId, args.sourceMatchUpId as string);
  for (const matchUp of byeHeld) {
    const stored = args.matchUpsMap?.drawMatchUps?.find(
      (candidate: MatchUp) => candidate.matchUpId === matchUp.matchUpId,
    );
    const side = matchUp.sides?.find((candidate) => candidate?.participantId === loserParticipantId)?.sideNumber;
    const key = stored && side && currentReceiptKey(stored, matchUp, args.drawDefinition, side);
    const entry = key && stored?.sideExitProvenance?.[key];
    // a direct carry records the source's own status twice; anything else (a produced exit) is not this relabel's
    if (!stored || !key || !entry || entry.matchUpStatus === entered) continue;
    if (entry.previousMatchUpStatus !== entry.matchUpStatus) continue;
    if (entry.matchUpStatus !== WALKOVER && entry.matchUpStatus !== DEFAULTED) continue;
    setSideExitProvenance({
      provenance: {
        ...stored.sideExitProvenance,
        [key]: { ...entry, matchUpStatus: entered, previousMatchUpStatus: entered },
      },
      matchUp: stored,
    });
    modifyMatchUpNotice({
      tournamentId: args.tournamentRecord?.tournamentId,
      drawDefinition: args.drawDefinition,
      context: 'relabelLoserExit',
      eventId: args.event?.eventId,
      event: args.event,
      matchUp: stored,
    });
  }
}

/** a result of its own: a score, or a decided status other than an exit this cascade can still move */
function hasResult(matchUp: HydratedMatchUp): boolean {
  return (
    !!checkScoreHasValue({ score: matchUp.score }) ||
    !!matchUp.winningSide ||
    matchUp.matchUpStatus === COMPLETED ||
    isAnyExit(matchUp.matchUpStatus)
  );
}

/**
 * The carry's winner has a result onward: in the next matchUp, or in the first one past any BYEs they were advanced
 * through. A BYE is passed, not played, so stopping at it missed the match they then won; withdrawing the carry
 * released them from a round they had reached by that result (census w1 9000087, FMLC 16/13: `Consolation|3|1`
 * won, then the winner taken out of `Consolation|4|1` when `Main|1|3`'s walkover was relabelled as played).
 *
 * A CONVERGENCE has no winner; what it decided is the exit it PRODUCED one round on, so the question is asked of
 * that exit's winner. Withdrawing an origin re-derives the convergence and withdraws its produced exit, which
 * would leave whoever won it standing a round further on, advanced out of an undecided matchUp (F2, FMLC 8:
 * `Consolation|2|1`'s produced walkover won, then `Consolation|3|1` played). A clear of the origin is refused
 * there, and the relabel leaves the convergence as it stands.
 *
 * `byesItCaused` also asks, of a convergence, what the BYEs it is the reason for passed on (`byesItCausedPlayedOn`, read
 * from the draw: `byeSeatsOwedTo`). Only the kind guard asks it: a change of kind dissolves the convergence and takes
 * those BYEs back, where a relabel that keeps the winner leaves both standing.
 */
export function winnerPlayedOn(
  standing: HydratedMatchUp,
  matchUps: HydratedMatchUp[] | undefined,
  drawDefinition: DrawDefinition,
  { depth = 0, byesItCaused = false }: { depth?: number; byesItCaused?: boolean } = {},
): ResultType & { playedOn?: boolean } {
  // bounded as a draw is: each step moves at least one round on
  if (depth > 32) return { playedOn: true };
  if (isDoubleExit(standing.matchUpStatus)) {
    const claimed = byesItCaused
      ? byesItCausedPlayedOn(standing, matchUps, drawDefinition, depth)
      : { playedOn: false };
    if (claimed.error || claimed.playedOn) return claimed;
    const produced = nextPlayable(standing, matchUps, drawDefinition);
    if (produced.error || !produced.next) return produced.error ? produced : { playedOn: false };
    return winnerPlayedOn(produced.next, matchUps, drawDefinition, { depth: depth + 1, byesItCaused });
  }
  if (!standing.winningSide) return { playedOn: false };
  const onward = nextPlayable(standing, matchUps, drawDefinition);
  if (onward.error) return onward;
  if (!onward.next || !hasResult(onward.next)) return { playedOn: false };
  if (hasEarnedResult(onward.next)) return { playedOn: true };
  // A CASCADE AWARD IS PASSED THROUGH, NOT STOPPED AT: its winner was carried on by it, and may have played on from
  // where it put them — across a link too (census de 9300887, DOUBLE_ELIMINATION 8/4: the Backdraw final awarded by a
  // carried walkover, its winner then beaten in the recorded Main final). Asked of the award's own winner, onward.
  return winnerPlayedOn(onward.next, matchUps, drawDefinition, { depth: depth + 1, byesItCaused });
}

/**
 * A double exit also decided the BYE it claimed for its loser seat, and whoever that BYE advanced may have played on.
 * Withdrawing an origin dissolves the convergence and its claim, and clearing the BYE takes them back out of the
 * matchUp they reached past it, leaving their recorded result standing on an undecided matchUp (census 21027128,
 * COMPASS 32/27 under `allowChangePropagation`: `West|1|7`'s convergence claimed a seat of `South|1|4`, and its BYE
 * passed a participant on into `South|3|1`, recorded RETIRED 6-3; re-entering `East|1|13`'s walkover as a played win
 * left it TO_BE_PLAYED holding the score). Asked of the first matchUp past the BYEs, as of a winner.
 */
function byesItCausedPlayedOn(
  standing: HydratedMatchUp,
  matchUps: HydratedMatchUp[] | undefined,
  drawDefinition: DrawDefinition,
  depth: number,
): ResultType & { playedOn?: boolean } {
  const claimedMatchUps = byeSeatsOwedTo({
    inContextDrawMatchUps: matchUps ?? [],
    matchUpId: standing.matchUpId,
    drawDefinition,
  });

  for (const claimed of claimedMatchUps) {
    const onward = claimed.matchUpStatus === BYE ? nextPlayable(claimed, matchUps, drawDefinition) : { next: claimed };
    if (onward.error) return onward;
    if (!onward.next || !hasResult(onward.next)) continue;
    if (hasEarnedResult(onward.next)) return { playedOn: true };
    const awarded = winnerPlayedOn(onward.next, matchUps, drawDefinition, { depth: depth + 1, byesItCaused: true });
    if (awarded.error || awarded.playedOn) return awarded;
  }
  return { playedOn: false };
}

/**
 * A result onward that somebody RECORDED — not one the cascade awarded on arrival.
 *
 * `hasResult` counts any exit status, and an exit standing pending until its opponent arrives is the cascade's own
 * award to whoever arrives: nobody played it and nobody entered it. Counting it as "played on" refused relabels the
 * draw had every reason to take back. Census 20012942 (DOUBLE_ELIMINATION 8/6): `Main|2|1`'s walkover relabelled as
 * played left `Backdraw|2|1` a convergence, because the produced exit's winner had then "won" `Backdraw|4|1` by
 * arriving opposite a carried walkover; the Backdraw stalled. An exit whose exiting side carries an origin is the
 * cascade's; one a director recorded carries none, and still refuses.
 */
export function hasEarnedResult(matchUp: HydratedMatchUp): boolean {
  if (!hasResult(matchUp)) return false;
  if (checkScoreHasValue({ score: matchUp.score }) || matchUp.matchUpStatus === COMPLETED) return true;
  if (!isAnyExit(matchUp.matchUpStatus)) return true;
  // An exit with no winner yet is the cascade's when it records the exit it was produced or carried from: a double
  // exit's produced exit, pending until somebody arrives, or two carried exits converged. A director's double exit
  // records no such origin. Read as earned, a pending produced exit one round on refused the relabel of the walkover
  // beneath it, and the stale carry then "converged" with the next arrival (census policy-off 20162213,
  // MODIFIED_FEED_IN_CHAMPIONSHIP 8/5: `Consolation|2|1` kept a walkover its loser no longer carried, `3|1` stalled).
  if (!matchUp.winningSide) {
    return !Object.values(matchUp.sideExitProvenance ?? {}).some((entry) => carriedExitStatus(entry));
  }
  const exitingSide = 3 - matchUp.winningSide;
  return !carriedExitStatus(matchUp.sideExitProvenance?.[exitingSide as 1 | 2]);
}

/** the winner matchUp onward, past any BYEs (bounded, as a draw is); a malformed round link is an error */
function nextPlayable(
  standing: HydratedMatchUp,
  matchUps: HydratedMatchUp[] | undefined,
  drawDefinition: DrawDefinition,
): ResultType & { next?: HydratedMatchUp } {
  let current: HydratedMatchUp | undefined = standing;
  for (let hops = 0; current && hops < 16; hops++) {
    const targetData = positionTargets({
      inContextDrawMatchUps: matchUps,
      matchUpId: current.matchUpId,
      inContextMatchUp: current,
      drawDefinition,
    });
    if (targetData.error) return decorateResult({ result: targetData, stack: 'nextPlayable' });
    const nextId: string | undefined = targetData.targetMatchUps?.winnerMatchUp?.matchUpId;
    const next: HydratedMatchUp | undefined = nextId
      ? matchUps?.find((matchUp) => matchUp.matchUpId === nextId)
      : undefined;
    if (next?.matchUpStatus !== BYE) return { next };
    current = next;
  }
  return {};
}

/**
 * Losing the carried exit sent the loser on (COMPASS, OLYMPIC), and they have a result there already: a
 * matchUp holding them in a structure fed, link after link, from the one they stand in. Withdrawing the
 * exit would leave them in two structures at once, since a result they earned onward is not released.
 */
export function loserPlayedOn(
  standing: HydratedMatchUp,
  matchUps: HydratedMatchUp[] | undefined,
  drawDefinition: DrawDefinition,
  participantId: string,
): boolean {
  const onward = new Set<string>();
  const pending = [standing.structureId as string];
  while (pending.length) {
    const sourceStructureId = pending.shift();
    for (const link of drawDefinition.links ?? []) {
      const target = link.target?.structureId;
      if (link.linkType !== LOSER || link.source?.structureId !== sourceStructureId || !target) continue;
      if (onward.has(target) || target === standing.structureId) continue;
      onward.add(target);
      pending.push(target);
    }
  }
  return (matchUps ?? []).some(
    (matchUp) =>
      onward.has(matchUp.structureId as string) &&
      matchUp.sides?.some((side) => side?.participantId === participantId) &&
      hasResult(matchUp) &&
      (!carriedFrom(matchUp, participantId) || carryPlayedOn(matchUp, matchUps, drawDefinition)),
  );
}

/**
 * Where the participant only CARRIED an exit in, the matchUp is the cascade's award to whoever stood opposite, and
 * that winner may have gone on and recorded a result: the same question the matchUp the loser stands in is asked
 * (`winnerPlayedOn`), one structure on. Census 20496362 (OLYMPIC 16/16, `allowChangePropagation`): Italo's walkover
 * carried through `West|1|4` into `South|1|2` was Uhura's award, and Uhura then beat Nicole in `South|2|1`.
 * Relabelling `East|1|7`'s walkover as played withdrew the carry and left her standing in a recorded result over
 * an undecided matchUp. A walk that cannot read the draw counts as played on, as the guard reads it.
 */
function carryPlayedOn(
  matchUp: HydratedMatchUp,
  matchUps: HydratedMatchUp[] | undefined,
  drawDefinition: DrawDefinition,
) {
  const onward = winnerPlayedOn(matchUp, matchUps, drawDefinition);
  return !!onward.error || !!onward.playedOn;
}

/** the participant's own side of this matchUp was carried in: the exit is the cascade's, not a result they earned */
function carriedFrom(matchUp: HydratedMatchUp, participantId: string): boolean {
  const side = matchUp.sides?.find((candidate) => candidate?.participantId === participantId)?.sideNumber;
  return !!side && !!carriedExitStatus(matchUp.sideExitProvenance?.[side]);
}

function withdraw(args: RelabelArgs, standing: HydratedMatchUp) {
  // scoped to the ONE matchUp the loser stands in: the source's id also names the winner's ARRIVAL in
  // their next matchUp, and that is not an exit to withdraw
  const stored = args.matchUpsMap?.drawMatchUps?.find((matchUp: MatchUp) => matchUp.matchUpId === standing.matchUpId);
  if (!stored) return;
  const mappedMatchUps = {
    [args.targetStructureId]: { matchUps: [stored], itemStructureIds: [] },
  } as MappedMatchUps;
  const withdrawnExits = withdrawProducedExits({
    sourceMatchUpId: args.sourceMatchUpId,
    drawDefinition: args.drawDefinition,
    mappedMatchUps,
  });
  applyWithdrawnExits({
    tournamentRecord: args.tournamentRecord,
    drawDefinition: args.drawDefinition,
    matchUpsMap: args.matchUpsMap,
    event: args.event,
    withdrawnExits,
  });
}

/**
 * The matchUp the withdrawal left UNDECIDED produces nothing, so every exit it had carried on is withdrawn too.
 * `withdraw` is scoped to the one matchUp the loser stands in, and `removeOnwardLoserPlacements` takes back its loser's
 * placements but not the exit that loser carried there. Census w1 9000479 (COMPASS 32/29): `East|1|7`'s walkover
 * relabelled as played reverted `West|1|4`, whose loser had carried a WALKOVER into `South|1|2` and converged there;
 * the loser went, its entry stayed, and `South|1|2` stood a double exit with an empty seat and a dead origin.
 * Withdrawn as any undo withdraws a source's products, identity-keyed; a convergence it leaves re-derives, and
 * `settleRederivedDoubleExits` settles it.
 */
function withdrawOnward(args: RelabelArgs, standing: HydratedMatchUp) {
  const stored = args.matchUpsMap?.drawMatchUps?.find((matchUp: MatchUp) => matchUp.matchUpId === standing.matchUpId);
  if (!stored || stored.winningSide || stored.matchUpStatus === BYE || isAnyExit(stored.matchUpStatus)) return;
  const withdrawnExits = withdrawProducedExits({
    mappedMatchUps: args.matchUpsMap?.mappedMatchUps,
    sourceMatchUpId: standing.matchUpId,
    drawDefinition: args.drawDefinition,
  });
  applyWithdrawnExits({
    tournamentRecord: args.tournamentRecord,
    drawDefinition: args.drawDefinition,
    matchUpsMap: args.matchUpsMap,
    event: args.event,
    withdrawnExits,
  });
}

/**
 * The same relabel on the route that directs nobody: the winner has already played on, so
 * `winningSideWithDownstreamDependencies` writes the status and score alone and `directLoser` never
 * runs (exit-cascade census seed 9000522, DEFAULTED re-entered as COMPLETED). Returns the context that
 * hands a carry to `setMatchUpStatus`'s `progressExitStatus` cascade, as `directParticipants` would (the
 * exiting side's reason is read from the source's side-keyed codes); a withdrawal is performed here.
 */
export function relabelWithoutDirection(params: {
  propagateRetirementAsExit?: boolean;
  propagateExitStatus?: boolean;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  matchUpsMap?: MatchUpsMap;
  matchUpStatus?: MatchUpStatusUnion;
  winningSide?: number;
  matchUpId: string;
  event?: Event;
}): ResultType & { context?: Record<string, unknown> } {
  const { matchUpId, matchUpStatus, winningSide, drawDefinition } = params;
  if (!params.propagateExitStatus || !winningSide) return {};

  const inContextDrawMatchUps = getAllDrawMatchUps({
    tournamentRecord: params.tournamentRecord,
    matchUpsMap: params.matchUpsMap,
    inContext: true,
    drawDefinition,
    event: params.event,
  }).matchUps;
  const targetData = positionTargets({ inContextDrawMatchUps, drawDefinition, matchUpId });
  if (targetData.error) return decorateResult({ result: targetData, stack: 'relabelWithoutDirection' });
  const loserMatchUp = targetData.targetMatchUps?.loserMatchUp;
  const targetStructureId = targetData.targetLinks?.loserTargetLink?.target?.structureId;
  if (!loserMatchUp || !targetStructureId) return {};

  const source = inContextDrawMatchUps?.find((matchUp) => matchUp.matchUpId === matchUpId);
  const loserParticipantId = source?.sides?.find((side) => side?.sideNumber === 3 - winningSide)?.participantId;
  const propagating = params.propagateRetirementAsExit ? [RETIRED, WALKOVER, DEFAULTED] : [WALKOVER, DEFAULTED];

  const relabel = relabelLoserExit({
    validExitToPropagate: propagating.includes(matchUpStatus ?? ''),
    propagateExitStatus: params.propagateExitStatus,
    tournamentRecord: params.tournamentRecord,
    matchUpsMap: params.matchUpsMap,
    // the status being entered: without it a WALKOVER <-> DEFAULTED re-entry never relabels the carry (`relabelsTheCarry`)
    sourceMatchUpStatus: matchUpStatus,
    sourceMatchUpId: matchUpId,
    event: params.event,
    loserParticipantId,
    targetStructureId,
    drawDefinition,
  });
  if (relabel.error) return relabel;
  if (!relabel.carry) return {};

  return {
    context: {
      matchUpsMap: params.matchUpsMap,
      sourceMatchUpStatus: matchUpStatus,
      sourceWinningSide: winningSide,
      sourceMatchUpId: matchUpId,
      progressExitStatus: true,
      loserParticipantId,
      loserMatchUp,
    },
  };
}
