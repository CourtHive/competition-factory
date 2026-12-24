import { matchUpsOf, positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { buildStructuralIndex } from '@Query/matchUps/structuralIndex';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { cloneData } from '@Tools/cloneState';
import { applyOutcomeOps } from './ops';

// constants and types
import type { DrawDefinition, Event, MatchUp, Structure, Tournament } from '@Types/tournamentTypes';
import type { MappedMatchUps, MatchUpsMap } from '@Types/factoryTypes';
import type { OutcomeOp, TemporalProjection } from './ops';
import type { HydratedMatchUp } from '@Types/hydrated';

/**
 * The outcome pipeline, v2: THE WORKING VIEW (executor plan § 3.2).
 *
 * The view is built from the structural index of the draw (§ 3.1.1), a TEAM draw included, or from a hydrated
 * array its caller hands it. As a plan's ops are folded, the working view is the draw as it will
 * stand once they are written: what the settle passes' has-work predicates read, where v1 reads the draw it has
 * written. Nothing here writes the record.
 *
 * COPY ON WRITE. A matchUp an op writes, and a structure whose assignments or stamp an op writes, get stored-shape
 * working copies; the draw itself is a shallow copy. Untouched objects are the live stored ones, read only. Each op is
 * folded into the copies by `applyOutcomeOps`, the one reducer the shadow apply uses: the overlay is that fold,
 * not a second model of the write.
 *
 * RE-DERIVATION, LOCAL. The matchUps an op wrote, and those whose sides read a reassigned drawPosition, are derived
 * again from the working copies: on an index base, by indexing again the top-level structures that hold them
 * (`buildStructuralIndex` scoped to those structures, whose round profiles are read whole), with no hydration; on a
 * hydrated base, by `getAllDrawMatchUps` projected to their ids (re-derived by projection). Each
 * replaces its entry in v2's copy of the array, through an id → index map built once. The matchUps map handed to it is
 * assembled from the call's, with the copies in place, rather than built again.
 *
 * In `differential` the view oracle (`decide.ts`) compares the working view with a hydration of the shadow-applied
 * record after every complete plan, so an invalidation this misses is a divergence before v2 writes.
 */
export type WorkingView = {
  inContextDrawMatchUps: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  matchUpsMap: MatchUpsMap;
  temporal?: TemporalProjection;
  /** fold `ops` into the working copies, then re-derive what they touched */
  apply: (ops: OutcomeOp[]) => { error?: string };
  /** what the view did, for a test to hold to the work bound (§ 3.6) */
  work: { copiedMatchUps: number; copiedStructures: number; rederived: number; projections: number };
};

/** the matchUps and the structure an op writes, a stamp's and those a withdrawn BYE clears the winner of included */
function namedBy(op: OutcomeOp): { matchUpIds: string[]; structureId?: string } {
  if (op.op === 'stampUpdatedAt') {
    if (op.entity === 'matchUp') return { matchUpIds: [op.id] };
    return { matchUpIds: [], structureId: op.entity === 'structure' ? op.id : undefined };
  }
  const cleared = op.op === 'withdrawBye' ? (op.clearedWinnerIds ?? []) : [];
  return {
    matchUpIds: 'matchUpId' in op && op.matchUpId ? [op.matchUpId, ...cleared] : cleared,
    structureId: 'structureId' in op ? op.structureId : undefined,
  };
}

type CreateWorkingViewArgs = {
  /** Diagnostic/planning cursor only; a complete ordered executor must still certify these effects. */
  clockFree?: boolean;
  inContextDrawMatchUps: HydratedMatchUp[];
  /** the base is the structural index (§ 3.1.1): what an op touches is indexed again, not hydrated */
  structural?: boolean;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  matchUpsMap: MatchUpsMap;
  event?: Event;
};

export function createWorkingView({
  clockFree,
  inContextDrawMatchUps: base,
  structural,
  tournamentRecord,
  drawDefinition,
  matchUpsMap: baseMap,
  event,
}: CreateWorkingViewArgs): WorkingView {
  const inContextDrawMatchUps = [...base];
  const indexOf = new Map(inContextDrawMatchUps.map((matchUp, index) => [matchUp.matchUpId, index]));
  const work = { copiedMatchUps: 0, copiedStructures: 0, rederived: 0, projections: 0 };
  const temporal = clockFree ? { scoredTimes: new Set<string>(), updatedAt: new Set<string>() } : undefined;

  // the top-level structure a matchUp's or an item structure's id belongs to, read once from the stored draw
  const topLevelOf = new Map<string, string>();
  for (const structure of drawDefinition.structures ?? []) {
    topLevelOf.set(structure.structureId, structure.structureId);
    for (const item of structuresOf(structure) ?? []) topLevelOf.set(item.structureId, structure.structureId);
  }
  const structureIdOf = new Map(inContextDrawMatchUps.map((matchUp) => [matchUp.matchUpId, matchUp.structureId]));

  const workingDraw: DrawDefinition = { ...drawDefinition, structures: [...(drawDefinition.structures ?? [])] };
  const copiedStructures = new Set<string>();
  const copiedMatchUps = new Map<string, MatchUp>();
  const parentOf = new Map(
    baseMap.drawMatchUps.flatMap((matchUp) =>
      (matchUp.tieMatchUps ?? []).map((line) => [line.matchUpId, matchUp.matchUpId]),
    ),
  );

  const copyStructure = (structure: Structure): Structure => {
    const items = structuresOf(structure);
    return {
      ...structure,
      ...(matchUpsOf(structure) ? { matchUps: [...(matchUpsOf(structure) ?? [])] } : {}),
      ...(positionAssignmentsOf(structure)
        ? { positionAssignments: positionAssignmentsOf(structure)?.map((assignment) => ({ ...assignment })) }
        : {}),
      ...(items ? { structures: items.map(copyStructure) } : {}),
    } as Structure;
  };

  const ensureStructure = (structureId?: string) => {
    const topLevelId = structureId && topLevelOf.get(structureId);
    if (!topLevelId || copiedStructures.has(topLevelId)) return;
    const index = workingDraw.structures?.findIndex((structure) => structure.structureId === topLevelId) ?? -1;
    if (index < 0 || !workingDraw.structures) return;
    workingDraw.structures[index] = copyStructure(workingDraw.structures[index]);
    copiedStructures.add(topLevelId);
    work.copiedStructures += 1;
  };

  const structureHolding = (structureId?: string): Structure | undefined => {
    const topLevel = workingDraw.structures?.find(
      (structure) => structure.structureId === topLevelOf.get(structureId ?? ''),
    );
    if (!topLevel || topLevel.structureId === structureId) return topLevel;
    return structuresOf(topLevel)?.find((item) => item.structureId === structureId);
  };

  const ensureMatchUp = (matchUpId: string) => {
    if (copiedMatchUps.has(matchUpId)) return;
    const parentId = parentOf.get(matchUpId) ?? matchUpId;
    const structureId = structureIdOf.get(parentId);
    ensureStructure(structureId);
    const matchUps = matchUpsOf(structureHolding(structureId));
    const index = matchUps?.findIndex((matchUp) => matchUp.matchUpId === parentId) ?? -1;
    if (!matchUps || index < 0) return;
    matchUps[index] = cloneData(matchUps[index]);
    for (const copied of [matchUps[index], ...(matchUps[index].tieMatchUps ?? [])])
      copiedMatchUps.set(copied.matchUpId, copied);
    work.copiedMatchUps += 1;
  };

  const overlayMap = (): MatchUpsMap => {
    const mappedMatchUps: MappedMatchUps = { ...baseMap.mappedMatchUps };
    for (const topLevelId of copiedStructures) {
      const topLevel = workingDraw.structures?.find((structure) => structure.structureId === topLevelId);
      for (const structure of [topLevel, ...(structuresOf(topLevel) ?? [])]) {
        if (structure && mappedMatchUps[structure.structureId])
          mappedMatchUps[structure.structureId] = {
            ...mappedMatchUps[structure.structureId],
            matchUps: matchUpsOf(structure) ?? mappedMatchUps[structure.structureId].matchUps,
          };
      }
    }
    const drawMatchUps = baseMap.drawMatchUps.map((matchUp) => copiedMatchUps.get(matchUp.matchUpId) ?? matchUp);
    return { mappedMatchUps, drawMatchUps };
  };

  // the structures holding what an op touched, indexed again from the working copies: a round profile is read whole
  const reindex = (affected: Set<string>) =>
    buildStructuralIndex({
      structureIds: new Set([...affected].map((matchUpId) => topLevelOf.get(structureIdOf.get(matchUpId) ?? '') ?? '')),
      // only what is read back below: an affected line's dual is affected too, and brings its lines
      matchUpIds: affected,
      drawDefinition: workingDraw,
      tournamentRecord,
      team: true,
      event,
    }).matchUps;

  /** RECORDED: a structure's assignments replaced whole change the sides of any of its matchUps */
  const replacedStructureMatchUps = (ops: OutcomeOp[]) =>
    ops.flatMap((op) => {
      if (op.op !== 'replaceStructureState') return [];
      const top = structureHolding(op.structureId);
      return [top, ...(structuresOf(top) ?? [])].flatMap((structure) =>
        (matchUpsOf(structure) ?? []).map((matchUp) => matchUp.matchUpId),
      );
    });

  const view: WorkingView = {
    inContextDrawMatchUps,
    drawDefinition: workingDraw,
    matchUpsMap: baseMap,
    temporal,
    work,
    apply(ops) {
      // COPY BEFORE WRITE, for every op by what it names: an object not copied here is the STORED one, and the fold
      // below would write into the live draw before v1 runs. Asked of the op, not of a list of op kinds, so an op added
      // later cannot slip past it (a seat cleared with no stamp beside it did, before this read the op's own ids)
      const affected = new Set<string>();
      for (const op of ops) {
        // A saved target can already hold both positions from one feeder. Leave a third arrival to
        // the placement writer, which can release a propagated BYE or refuse the call unchanged.
        if (op.op === 'setMatchUpDrawPositions' && op.drawPositions.length > 2)
          return { error: `no free position in ${op.matchUpId}` };
        const { matchUpIds, structureId } = namedBy(op);
        for (const matchUpId of matchUpIds) {
          ensureMatchUp(matchUpId);
          if (!copiedMatchUps.has(matchUpId)) return { error: `working view cannot copy ${matchUpId}` };
          affected.add(parentOf.get(matchUpId) ?? matchUpId);
          affected.add(matchUpId);
        }
        if (structureId) ensureStructure(structureId);
      }

      const applied = applyOutcomeOps(workingDraw, ops, undefined, { temporal });
      if (applied.error) return applied;

      // a reassigned, emptied, BYE-given or BYE-freed drawPosition changes the sides of every matchUp in that structure
      // that holds it (a BYE withdrawn beside a standing BYE leaves its matchUp a BYE, unwritten)
      const seatOps = new Set(['assignPosition', 'clearPosition', 'relabelPosition', 'assignBye', 'withdrawBye']);
      for (const op of ops) {
        if (!seatOps.has(op.op) || !('drawPosition' in op) || !('structureId' in op)) continue;
        for (const matchUp of matchUpsOf(structureHolding(op.structureId)) ?? [])
          if (matchUp.drawPositions?.includes(op.drawPosition)) affected.add(matchUp.matchUpId);
      }

      replacedStructureMatchUps(ops).forEach((matchUpId) => affected.add(matchUpId));

      // a dual's lines are built through it (its drawPositions, its sides' line-ups): what changes the dual, changes them
      for (const matchUpId of [...affected]) {
        // An assignment can affect a dual without writing its stored matchUp, so it has no working copy.
        const matchUp = copiedMatchUps.get(matchUpId) ?? base[indexOf.get(matchUpId) ?? -1];
        for (const line of matchUp?.tieMatchUps ?? []) affected.add(line.matchUpId);
      }

      view.matchUpsMap = overlayMap();
      if (!affected.size) return {};
      work.projections += 1;
      const rederived = structural
        ? reindex(affected)
        : (getAllDrawMatchUps({
            matchUpFilters: { matchUpIds: [...affected] },
            matchUpsMap: view.matchUpsMap,
            drawDefinition: workingDraw,
            tournamentRecord,
            inContext: true,
            event,
          }).matchUps ?? []);
      for (const matchUp of rederived) {
        if (!affected.has(matchUp.matchUpId)) continue;
        const index = indexOf.get(matchUp.matchUpId);
        if (index === undefined) continue;
        retainTargets(matchUp, base[index]);
        inContextDrawMatchUps[index] = matchUp;
        work.rederived += 1;
      }
      return {};
    },
  };
  return view;
}

// A reindexed record still needs the target IDs inferred from round positions on the private projection.
function retainTargets(matchUp: HydratedMatchUp, source: HydratedMatchUp) {
  if (!matchUp.winnerMatchUpId && source.winnerMatchUpId) matchUp.winnerMatchUpId = source.winnerMatchUpId;
  if (!matchUp.loserMatchUpId && source.loserMatchUpId) matchUp.loserMatchUpId = source.loserMatchUpId;
}
