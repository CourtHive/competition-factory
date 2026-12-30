import { byeSeatsOwedTo } from '@Query/drawDefinition/feederSendsNobody';
import { carriedExitStatus } from '@Helpers/drawTopology/sideExitProvenance';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { isAnyExit, isDoubleExit } from '@Validators/isExit';
import { decorateResult } from '@Functions/global/decorateResult';
import { positionTargets } from './positionTargets';

// constants and types
import { BYE, COMPLETED } from '@Constants/matchUpStatusConstants';
import { LOSER } from '@Constants/drawDefinitionConstants';
import type { DrawDefinition } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { ResultType } from '@Types/factoryTypes';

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

/** a result of its own: a score, or a decided status other than an exit this cascade can still move */
export function hasResult(matchUp: HydratedMatchUp): boolean {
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
