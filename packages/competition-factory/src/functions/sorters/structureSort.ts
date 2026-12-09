import { matchUpsOf, positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';

// constants and types
import { BYE, completedMatchUpStatuses } from '@Constants/matchUpStatusConstants';
import { ROUND_TARGET } from '@Constants/extensionConstants';
import type { StructureSortConfig } from '@Types/factoryTypes';
import { MatchUp, Structure } from '@Types/tournamentTypes';
import {
  aggregateOrder,
  finishOrder,
  stageOrder,
  AGGREGATE_EVENT_STRUCTURES,
  FINISHING_POSITIONS,
  MAIN,
} from '@Constants/drawDefinitionConstants';

export function structureSort(
  a: Structure | undefined,
  b: Structure | undefined,
  config?: StructureSortConfig,
): number {
  const getRoundTarget = (element: Structure | undefined) =>
    firstClassOrExtension({ element, attribute: 'roundTarget', name: ROUND_TARGET });

  const completed = config?.deprioritizeCompleted;
  const aggregate = config?.mode === AGGREGATE_EVENT_STRUCTURES && aggregateOrder;
  const finish = config?.mode === FINISHING_POSITIONS && finishOrder;

  const orderProtocol = finish || aggregate || stageOrder;

  const isMain1 = (s: Structure | undefined) => s?.stage === MAIN && s?.stageSequence === 1;
  const protocolSequence = (s: Structure | undefined): number => {
    if (isMain1(s)) return -1;
    // a structure without a stage has no place in the protocol: NaN, as reading an absent key gave
    return s?.stage ? orderProtocol[s.stage] : NaN;
  };

  // a round robin is a CONTAINER: its matchUps and positionAssignments live on its groups
  const structureMatchUps = (s?: Structure): MatchUp[] => {
    const groups = structuresOf(s);
    return groups ? groups.flatMap((group) => matchUpsOf(group) ?? []) : (matchUpsOf(s) ?? []);
  };
  const assignmentsCount = (s?: Structure): number | undefined => {
    const groups = structuresOf(s);
    if (!groups) return positionAssignmentsOf(s)?.length;
    return groups.flatMap((group) => positionAssignmentsOf(group) ?? []).length;
  };

  // a matchUp that will never be played (a BYE; completedMatchUpStatuses already holds ABANDONED, CANCELLED and
  // DEAD_RUBBER) does not keep a structure from reading as completed
  const isCompleted = ({ matchUpStatus }: MatchUp) =>
    !!matchUpStatus && (matchUpStatus === BYE || completedMatchUpStatuses.includes(matchUpStatus));
  const completedStructure = (s?: Structure): number => (structureMatchUps(s).every(isCompleted) ? 1 : 0);

  return (
    (completed && completedStructure(a) - completedStructure(b)) ||
    (aggregate && protocolSequence(a) - protocolSequence(b)) ||
    ((a?.stage && orderProtocol[a.stage]) || 0) - ((b?.stage && orderProtocol[b.stage]) || 0) ||
    (getRoundTarget(a) || 0) - (getRoundTarget(b) || 0) ||
    (!finish && !aggregate && (assignmentsCount(b) ?? Infinity) - (assignmentsCount(a) ?? Infinity)) ||
    (a?.stageSequence ?? 0) - (b?.stageSequence ?? 0) ||
    (getMinFinishingPositionRange(a) || 0) - (getMinFinishingPositionRange(b) || 0)
  );
}

/** the fields read: a structure's matchUps, of which a round robin container has none of its own */
type FinishingRangeStructure = { matchUps?: Pick<MatchUp, 'finishingPositionRange'>[] };

export function getMinFinishingPositionRange(structure?: Structure | FinishingRangeStructure): number {
  const matchUps: FinishingRangeStructure['matchUps'] =
    structure && 'matchUps' in structure ? structure.matchUps : undefined;
  // only matchUps with a winner range count; a structure with none has a minimum of 0
  const sums = (matchUps ?? [])
    .map((matchUp) => matchUp.finishingPositionRange?.winner ?? [])
    .filter((range: number[]) => range.length)
    .map((range: number[]) => range.reduce((a, b) => a + b, 0));
  return sums.length ? Math.min(...sums) : 0;
}
