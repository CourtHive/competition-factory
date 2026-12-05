import { propagatesByeOnDoubleExit } from '@Query/drawDefinition/propagatesByeOnDoubleExit';
import { getDrawPositionWinCount } from '@Query/matchUp/getDrawPositionWinCount';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { carriedExitStatus } from '@Helpers/drawTopology/sideExitProvenance';
import { matchUpHoldsBye } from '@Query/drawDefinition/getByeCrossings';
import { structuresOf } from '@Helpers/drawTopology/structureMembers';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { positionTargets } from '@Query/matchUp/positionTargets';
import { teamLevelMatchUps } from '@Acquire/teamLevelMatchUps';
import { isDoubleExit } from '@Validators/isExit';

// constants and types
import { DrawDefinition, DrawLink, PositionAssignment } from '@Types/tournamentTypes';
import { MatchUpsMap, PolicyDefinitions } from '@Types/factoryTypes';
import { FIRST_MATCHUP } from '@Constants/drawDefinitionConstants';
import { HydratedMatchUp } from '@Types/hydrated';

/** why the matchUp feeding a loser seat will never send anyone across the link */
export type FeederSendsNobody = 'FEEDER_HOLDS_BYE' | 'DOUBLE_EXIT' | 'NOBODY_LOST' | 'EXIT_PENDING' | 'LINK_EXCLUDES';

/**
 * WILL THE MATCHUP FEEDING A LOSER SEAT EVER SEND ANYONE ACROSS THE LINK? Read from the draw as it stands.
 *
 * It sends nobody, and the reason is returned, when it
 *
 *  - holds a BYE: a BYE matchUp has no winner or loser, so nothing comes down its loser link (`FEEDER_HOLDS_BYE`);
 *  - is a double exit (`DOUBLE_EXIT`);
 *  - is decided and its losing side holds nobody: it was won against a produced or carried exit (`NOBODY_LOST`);
 *  - is undecided and one side holds, alone, the exit a double exit produced along its winner path or straight over its
 *    loser link, which is the side that will lose (`EXIT_PENDING`; an exit relayed further waits for the award);
 *  - feeds a FIRST_MATCHUP link and every participant who could lose it already has a scored win, so none crosses
 *    (`getDrawPositionWinCount`, the engine's own eligibility rule; `LINK_EXCLUDES`).
 *
 * Otherwise it returns `undefined`: somebody will cross, or has.
 *
 * Measured 2026-10-21 over 2,493,487 loser-link seat observations in the census gate inputs and 118,803 in the
 * exitPropagation suite: wherever this returns a reason, the seat held a BYE or a carried exit (or was still empty,
 * awaiting the feeder's resolution); wherever it returns `undefined`, the seat never held a propagated BYE. It is the
 * reading that replaces the `byeClaims` ledger, which records who claimed a BYE and so depends on the order results
 * were entered.
 *
 * `withdrawn` names matchUps being unwound, which still read as what they were until the unwind rewrites them. A feeder
 * among them is judged as it will stand: undecided, holding only the exits whose origins are not being withdrawn.
 */
export function feederSendsNobody({
  inContextDrawMatchUps,
  loserTargetLink,
  drawDefinition,
  withdrawn,
  feeder,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  loserTargetLink?: DrawLink;
  withdrawn?: Set<string>;
  feeder: HydratedMatchUp;
}): FeederSendsNobody | undefined {
  if (matchUpHoldsBye({ drawDefinition, matchUp: feeder })) return 'FEEDER_HOLDS_BYE';

  const beingUnwound = !!withdrawn?.has(feeder.matchUpId);
  const originWithdrawn = (sideNumber: number) =>
    !!withdrawn?.has(feeder.sideExitProvenance?.[sideNumber]?.sourceMatchUpId ?? '');
  // an exit a double exit produced, standing alone on its side, in the matchUp its winner path or its loser link feeds:
  // nobody will ever stand there, so the side loses whoever arrives opposite, and the loser seat is owed its BYE at once,
  // while the exit still waits for that arrival (census F2 policy off, `censusF2RefusalRegression20261011`). An exit
  // relayed a round on in the other structure, by the reservation of the matchUp the loser link feeds, waits for the
  // award, and its seat is owed a BYE only then (`anUndoneAwardTakesBackItsLoserSeatBye`)
  const pendingProducedExit = (sideNumber: number) => {
    const entry = feeder.sideExitProvenance?.[sideNumber];
    if (!carriedExitStatus(entry) || !isDoubleExit(entry?.previousMatchUpStatus) || originWithdrawn(sideNumber))
      return false;
    if (feeder.sides?.some((side) => side?.sideNumber === sideNumber && side.participantId)) return false;
    const source = inContextDrawMatchUps.find((candidate) => candidate.matchUpId === entry?.sourceMatchUpId);
    return !!source && (source.structureId === feeder.structureId || source.loserMatchUpId === feeder.matchUpId);
  };

  if (!beingUnwound && isDoubleExit(feeder.matchUpStatus)) return 'DOUBLE_EXIT';
  const decided = !beingUnwound && !!feeder.winningSide;
  if (decided) {
    const losingSideNumber = 3 - (feeder.winningSide as number);
    const losingSide = feeder.sides?.find((side) => side?.sideNumber === losingSideNumber);
    if (!losingSide?.participantId && !originWithdrawn(losingSideNumber)) return 'NOBODY_LOST';
  } else if ([1, 2].some((sideNumber) => pendingProducedExit(sideNumber))) {
    return 'EXIT_PENDING';
  }

  if (loserTargetLink?.linkCondition !== FIRST_MATCHUP) return undefined;
  const earlier = inContextDrawMatchUps.filter(
    (candidate) =>
      candidate.structureId === feeder.structureId && (candidate.roundNumber ?? 0) < (feeder.roundNumber ?? 0),
  );
  const candidates = (feeder.sides ?? []).filter((side) => !decided || side?.sideNumber !== feeder.winningSide);
  const everyCandidateHasWon =
    candidates.length > 0 &&
    candidates.every(
      (side) =>
        !!side?.drawPosition &&
        getDrawPositionWinCount({ sourceMatchUps: teamLevelMatchUps(earlier), drawPosition: side.drawPosition }) > 0,
    );
  return everyCandidateHasWon ? 'LINK_EXCLUDES' : undefined;
}

/**
 * The loser seats holding a propagated BYE that a matchUp is the reason for, read from the draw: seats it
 * feeds across its loser link; seats fed by a matchUp that carries an exit it produced; and, transitively, seats fed by
 * a matchUp that holds one of those BYEs, since a BYE matchUp sends nobody either. Each is returned as the matchUp the
 * seat belongs to. This is what the `byeClaims` ledger recorded as the matchUp's claims, without depending on the order
 * results were entered.
 */
export function byeSeatsOwedTo(args: {
  inContextDrawMatchUps: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  matchUpId: string;
}): HydratedMatchUp[] {
  return byeSeatPositionsOwedTo(args).map(({ matchUp }) => matchUp);
}

/** {@link byeSeatsOwedTo}, with each seat's structure and drawPosition, in the order the seats were found */
export function byeSeatPositionsOwedTo({
  inContextDrawMatchUps,
  drawDefinition,
  matchUpId,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  matchUpId: string;
}): { matchUp: HydratedMatchUp; structureId: string; drawPosition: number }[] {
  const sources = new Set<string>([matchUpId]);
  const seats = new Map<string, { matchUp: HydratedMatchUp; structureId: string; drawPosition: number }>();
  const assignmentsOf = new Map<string, PositionAssignment[]>();
  const assignments = (structureId: string) => {
    if (!assignmentsOf.has(structureId))
      assignmentsOf.set(structureId, getPositionAssignments({ drawDefinition, structureId }).positionAssignments ?? []);
    return assignmentsOf.get(structureId) ?? [];
  };
  let grown = true;
  while (grown) {
    grown = false;
    for (const feeder of inContextDrawMatchUps) {
      if (!feeder.loserMatchUpId) continue;
      const fromSource =
        sources.has(feeder.matchUpId) ||
        Object.values(feeder.sideExitProvenance ?? {}).some(
          (entry) => !!carriedExitStatus(entry) && sources.has(entry?.sourceMatchUpId ?? ''),
        );
      if (!fromSource) continue;
      const { loserMatchUp, loserTargetDrawPosition } =
        positionTargets({
          matchUpId: feeder.matchUpId,
          inContextMatchUp: feeder,
          inContextDrawMatchUps,
          drawDefinition,
        })?.targetMatchUps ?? {};
      if (!loserMatchUp?.structureId || !loserTargetDrawPosition || seats.has(loserMatchUp.matchUpId)) continue;
      const seat = assignments(loserMatchUp.structureId).find((a) => a.drawPosition === loserTargetDrawPosition);
      if (!seat?.bye || !seat.byeFromPropagation) continue;
      seats.set(loserMatchUp.matchUpId, {
        structureId: loserMatchUp.structureId,
        drawPosition: loserTargetDrawPosition,
        matchUp: loserMatchUp,
      });
      sources.add(loserMatchUp.matchUpId);
      grown = true;
    }
  }
  return [...seats.values()];
}

/**
 * Does a loser seat whose feeder sends nobody show that with a BYE? Yes, except that a double
 * exit's loser seat shows the exit it produced when `doubleExitPropagateBye` is false, whether the double exit was
 * entered or two exits converged into it, unless the seat is a fed-in position (`hasFedDrawPosition`), which takes a BYE
 * whatever the policy. Before this rule a converged double exit's seat held a BYE or the produced exit depending on the
 * order the results were entered (`reclaimSingleExitBye` against the settled-seat rule, seed 20694910).
 */
export function seatShowsBye({
  appliedPolicies,
  seatMatchUp,
  reason,
}: {
  appliedPolicies?: PolicyDefinitions;
  seatMatchUp?: HydratedMatchUp;
  reason?: FeederSendsNobody;
}): boolean {
  if (!reason) return false;
  if (reason !== 'DOUBLE_EXIT' || propagatesByeOnDoubleExit(appliedPolicies)) return true;
  return !!seatMatchUp?.hasFedDrawPosition;
}

/**
 * DOES THE BYE ON THIS LOSER SEAT STILL STAND? Read from the draw, not from the retired `byeClaims` ledger.
 *
 * It stands while the matchUp feeding the seat across a link sends nobody (`feederSendsNobody`) and a BYE is how the
 * seat shows that (`seatShowsBye`). The seat is a drawPosition in its structure, so a BYE that has
 * advanced is judged by the seat it started from. `withdrawn` names matchUps being unwound, judged as they will stand.
 *
 * `getInContextDrawMatchUps` hands over the draw already hydrated, read only when it is needed (`positionActions`
 * shares one hydration across the refusals its offer asks); without it the draw is hydrated here. A structure no link
 * targets has no loser seat, and is answered without hydrating.
 */
export function byeSeatStands({
  getInContextDrawMatchUps,
  appliedPolicies,
  drawDefinition,
  drawPosition,
  matchUpsMap,
  structureId,
  withdrawn,
}: {
  getInContextDrawMatchUps?: () => HydratedMatchUp[];
  appliedPolicies?: PolicyDefinitions;
  drawDefinition: DrawDefinition;
  matchUpsMap?: MatchUpsMap;
  withdrawn?: Set<string>;
  drawPosition?: number;
  structureId?: string;
}): boolean {
  if (!drawPosition || !structureId) return false;
  if (!linkTargets({ drawDefinition, structureId })) return false;
  const inContextDrawMatchUps =
    getInContextDrawMatchUps?.() ??
    getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap })?.matchUps ??
    [];
  return inContextDrawMatchUps.some((feeder) => {
    if (!feeder.loserMatchUpId) return false;
    const targetData = positionTargets({
      matchUpId: feeder.matchUpId,
      inContextMatchUp: feeder,
      inContextDrawMatchUps,
      drawDefinition,
    });
    const { loserMatchUp, loserTargetDrawPosition } = targetData?.targetMatchUps ?? {};
    if (loserMatchUp?.structureId !== structureId || loserTargetDrawPosition !== drawPosition) return false;
    const loserTargetLink = targetData?.targetLinks?.loserTargetLink;
    const reason = feederSendsNobody({ inContextDrawMatchUps, loserTargetLink, drawDefinition, withdrawn, feeder });
    return seatShowsBye({ reason, appliedPolicies, seatMatchUp: loserMatchUp });
  });
}

/** whether a link targets the structure, the structure containing it, or a structure it contains (round robin groups) */
function linkTargets({
  drawDefinition,
  structureId,
}: {
  drawDefinition: DrawDefinition;
  structureId: string;
}): boolean {
  const targetIds = new Set((drawDefinition.links ?? []).map((link) => link.target?.structureId));
  return (drawDefinition.structures ?? []).some((structure) => {
    const family = [structure.structureId, ...(structuresOf(structure) ?? []).map((child) => child.structureId)];
    return family.includes(structureId) && family.some((id) => targetIds.has(id));
  });
}
