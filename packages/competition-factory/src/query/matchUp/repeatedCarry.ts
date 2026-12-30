import { entered, indexed } from './enteredFrom';
import { carriedExitStatus, getSideExitProvenance } from '@Helpers/drawTopology/sideExitProvenance';

// constants and types
import { BYE, COMPLETED, DEFAULTED, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import type { DrawDefinition, MatchUp, MatchUpStatusUnion } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';

type CarryRequest = {
  matchUpStatus?: MatchUpStatusUnion;
  winningSide?: number;
  flags: {
    propagateExitStatus?: boolean;
    propagateRetirementAsExit: boolean;
    preserveExitDecision?: boolean;
    propagatingExit?: boolean;
    enableAutoCalc?: boolean;
  };
};

/** an exit carried in from this source stands on a side of the matchUp */
export function carriesExitFrom(matchUp?: HydratedMatchUp, sourceMatchUpId?: string): boolean {
  return Object.values(getSideExitProvenance({ matchUp }) ?? {}).some(
    (entry) => entry?.sourceMatchUpId === sourceMatchUpId && !!carriedExitStatus(entry),
  );
}

// A self receipt records a director's decision. A result produced
// by an upstream exit cannot change that donor's choice on re-entry.
function ownsLinkedLoser(source: MatchUp, target: HydratedMatchUp, matches?: HydratedMatchUp[]) {
  if (Object.values(source.sideExitProvenance ?? {}).some((r) => r.sourceMatchUpId !== source.matchUpId)) return false;
  const held = matches?.find((m) => m.matchUpId === source.matchUpId);
  const loser = held?.sides?.find((s) => s.sideNumber === 3 - source.winningSide!)?.participantId;
  return !!loser && target.sides?.some((s) => s.participantId === loser);
}

// A repeated exit can change its own carry without changing the winner.
// Read the receipt, including a carry that passed through a BYE. A final
// sends both players to its Decider on loss count alone.
export function repeatedCarry(
  request: CarryRequest,
  source: MatchUp,
  matches: HydratedMatchUp[] | undefined,
  draw: DrawDefinition,
  team: boolean,
) {
  const { matchUpStatus, winningSide, flags } = request;
  if (!winningSide || source.winningSide !== winningSide) return;
  const previous = source.matchUpStatus;
  if (previous !== WALKOVER && previous !== DEFAULTED && previous !== RETIRED) return;
  const retirement = matchUpStatus === RETIRED && flags.propagateExitStatus && flags.propagateRetirementAsExit;
  const played = matchUpStatus === undefined || matchUpStatus === COMPLETED;
  const correcting = previous !== RETIRED && (played || (team ? matchUpStatus === RETIRED && !retirement : retirement));
  // A dual played to the same winner retracts its former exit. Repeating
  // the exit or carrying a new one is a different call.
  if (team && (!correcting || flags.enableAutoCalc)) return;
  if (!correcting && previous !== matchUpStatus) return;
  if (
    !source.loserMatchUpId ||
    source.loserMatchUpId === source.winnerMatchUpId ||
    source.collectionId ||
    flags.propagatingExit
  )
    return;
  const target = matches?.find((m) => m.matchUpId === source.loserMatchUpId);
  if (!target) return;
  if (draw.drawType !== DOUBLE_ELIMINATION && !ownsLinkedLoser(source, target, matches)) return;
  const receipt = Object.values(target.sideExitProvenance ?? {}).find((r) => r.sourceMatchUpId === source.matchUpId);
  const label = previous === RETIRED ? WALKOVER : previous;
  if (receipt && (carriedExitStatus(receipt) !== label || receipt.previousMatchUpStatus !== previous)) return;
  const carried =
    carriesExitFrom(target, source.matchUpId) ||
    (target.matchUpStatus === BYE &&
      !!matches?.some((m) => m.structureId === target.structureId && carriesExitFrom(m, source.matchUpId)));
  // A played result cancels the old exit even if propagation was declined or
  // omitted. The same proof lets the downstream guard check the old award.
  if (correcting) return carried ? { carried, next: !!retirement, corrected: true as const } : undefined;
  const eligible = matchUpStatus !== RETIRED || flags.propagateRetirementAsExit;
  if (!eligible && !carried) return;
  const explicit = flags.preserveExitDecision ? undefined : flags.propagateExitStatus;
  // A retirement that was already carried stands until explicitly withdrawn.
  const next = explicit !== false && (carried || (explicit === true && eligible));
  return { carried, next };
}

/** the call writes a single exit that v1 would carry across a loser link (`directLoser`'s `validExitToPropagate`) */
export function propagatesSingleExit({ matchUpStatus, flags }: CarryRequest): boolean {
  if (!flags.propagateExitStatus) return false;
  return (
    matchUpStatus === WALKOVER ||
    matchUpStatus === DEFAULTED ||
    (matchUpStatus === RETIRED && flags.propagateRetirementAsExit)
  );
}

/** A match of two teams on the loser's way, past any BYE, whose entered result an exit entered here would replace. */
export function enteredWhereCarried(
  request: CarryRequest,
  view: {
    isTeam: boolean;
    inContextDrawMatchUps?: HydratedMatchUp[];
    targets: { loserMatchUpId?: string; sideParticipantIds: { 1?: string; 2?: string } };
  },
): string | undefined {
  if (!view.isTeam || !propagatesSingleExit(request)) return undefined;
  const seen = new Set<string>();
  let target = indexed(view, view.targets.loserMatchUpId);
  while (target?.matchUpStatus === BYE && !seen.has(target.matchUpId)) {
    seen.add(target.matchUpId);
    target = indexed(view, target.winnerMatchUpId);
  }
  const loser = request.winningSide && view.targets.sideParticipantIds[request.winningSide === 1 ? 2 : 1];
  const teams = target?.sides?.flatMap((side) => side.participantId ?? []) ?? [];
  return target && loser && teams.length === 2 && teams.includes(loser) && entered(target)
    ? target.matchUpId
    : undefined;
}
