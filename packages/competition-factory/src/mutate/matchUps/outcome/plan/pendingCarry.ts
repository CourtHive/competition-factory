import { getSideExitProvenance } from '@Helpers/drawTopology/sideExitProvenance';
import { firstMatchRemoval } from './firstMatchRemoval';
import { heldByeCarryWithdrawal } from './carriedExit';
import { indexed, storedLoserId } from './planShared';
import { removalCertified } from './landingRemoval';
import { withdrawnExitReset } from './unwindPath';

// constants and types
import type { DrawDefinition, MatchUpStatusUnion, SideExitProvenanceEntry } from '@Types/tournamentTypes';
import { BYE, COMPLETED, DEFAULTED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { OutcomeRequest, OutcomeView } from '../types';
import type { OutcomeOp } from '../ops';

/** the call's matchUp, the draw it stands in, and the status asked for */
export type CarrySource = { drawDefinition?: DrawDefinition; matchUpId?: string; matchUpStatus?: MatchUpStatusUnion };

// A saved correction to a played win can still have the former exit
// on the linked bye. Omission does not ask to withdraw it.
export function withdrawsEarlierCarry({ existing, targets, isTeam }: OutcomeView, request: OutcomeRequest) {
  return (
    !isTeam &&
    existing.matchUpStatus === COMPLETED &&
    targets.loserMatchUpStatus === BYE &&
    targets.loserMatchUpCarriesSourceExit &&
    (request.matchUpStatus === WALKOVER || request.matchUpStatus === DEFAULTED) &&
    request.flags.propagateExitStatus === false &&
    !request.flags.preserveExitDecision
  );
}

/**
 * C27: a cleared single exit whose loser carried it across the link, the carry still pending there: the loser matchUp
 * holds the exit this matchUp produced, awarded to the side opposite the carrier with nobody (and no BYE) there yet.
 * v1's `removeDirectedParticipants` takes back the exits the matchUp produced first (`withdrawProducedExits` →
 * `applyWithdrawnExits`: the loser matchUp back to be played, its provenance gone), then the
 * winner's position (`removeDirectedWinner`), then the carrier's seat (`removeDirectedLoser`). Certified as 2c-1's
 * landing removal is (`removalCertified`): the loser matchUp the only one this matchUp's provenance reaches, the carrier
 * gone nowhere past it. Undefined, the call v1's, otherwise. Planned on the cleared route (`removedOps`) and on a result
 * turned double exit (`resultToDoubleExit`) or to the other winner (`replacedLoserOps`), whose removal is the same
 * `removeDirectedParticipants`.
 */
export function pendingCarryWithdrawal(view: OutcomeView, carry?: CarrySource): string | undefined {
  const { targets } = view;
  if (!carry?.drawDefinition || !carry.matchUpId) return undefined;
  const { loserMatchUpId, loserStructureId, loserTargetDrawPosition, loserTargetSeat } = targets;
  if (!loserMatchUpId || !loserStructureId || !loserTargetDrawPosition) return undefined;
  if (targets.loserLink?.linkCondition && firstMatchRemoval(view, carry) !== 'vacated') return undefined;
  const carrier = storedLoserId(view);
  if (!carrier || loserTargetSeat?.participantId !== carrier || loserTargetSeat.opponentBye) return undefined;
  if (targets.loserMatchUpStatus !== WALKOVER && targets.loserMatchUpStatus !== DEFAULTED) return undefined;
  if (!targets.loserMatchUpCarriesSourceExit) return undefined;
  const source = indexed(view, carry.matchUpId);
  const loserMatchUp = indexed(view, loserMatchUpId);
  if (!source || !loserMatchUp || loserMatchUp.structureId === source.structureId || loserMatchUp.collectionId)
    return undefined;
  // the carrier's entry the loser matchUp's only provenance
  const entries = Object.values(getSideExitProvenance({ matchUp: loserMatchUp }) ?? {}).filter(
    (entry): entry is SideExitProvenanceEntry => !!entry,
  );
  if (entries.length !== 1 || entries[0]?.sourceMatchUpId !== carry.matchUpId) return undefined;
  const certified = removalCertified(
    view,
    carry.drawDefinition,
    source,
    loserMatchUp,
    loserTargetDrawPosition,
    carrier,
  );
  return certified ? loserMatchUpId : undefined;
}

/**
 * C27 owns a call whole or not at all. The removal's refusal (`removedLoserReason`) records the matchUp whose carry it
 * admitted; a call planned past it but not owned is given back that refusal (`wholeCarry`), so it keeps the reason it has
 * without C27. One plan per call, so the record is the call's own: taken (and cleared) as the call's plan is decided.
 */
let admittedCarry: string | undefined;

export function admitPendingCarry(loserMatchUpId: string | undefined, carry?: CarrySource): string | undefined {
  if (loserMatchUpId) admittedCarry = carry?.matchUpId;
  return loserMatchUpId;
}

export function takeAdmittedCarry(): string | undefined {
  const matchUpId = admittedCarry;
  admittedCarry = undefined;
  return matchUpId;
}

/** the pending carry withdrawn, ahead of the winner's and the carrier's removal (v1's order) */
export function withPendingCarry(
  view: OutcomeView,
  carry: CarrySource | undefined,
  removal: () => OutcomeOp[],
  { reproduced }: { reproduced?: boolean } = {},
): OutcomeOp[] {
  const loserMatchUpId = pendingCarryWithdrawal(view, carry);
  if (loserMatchUpId) return [...withdrawnExitReset(loserMatchUpId), ...removal()];
  const held = heldByeCarryWithdrawal(view, carry?.matchUpId, { reproduced });
  return held ? [...held, ...removal()] : removal();
}
