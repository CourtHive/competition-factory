import { drawPositionAssignmentRefusal } from '@Query/drawDefinition/drawPositionAssignmentRefusal';
import { assignDrawPosition as assignPosition } from '@Mutate/matchUps/drawPositions/positionAssignment';
import { setFirstClassOrExtension } from '@Mutate/extensions/setFirstClassOrExtension';
import { resolveDrawPositions } from '@Helpers/positioning/drawPositionsResolver';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { findStructure } from '@Acquire/findStructure';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { randomSource } from '@Tools/prng';

// constants and types
import { INVALID_VALUES, MISSING_DRAW_DEFINITION, NOT_FOUND, type ErrorType } from '@Constants/errorConditionConstants';
import { DRAFT_STATE } from '@Constants/extensionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { nowIso } from '@Tools/clock';
import type { ResultType } from '@Types/factoryTypes';
import type {
  DraftState,
  DraftTier,
  DrawDefinition,
  Event,
  PositionAssignment,
  Tournament,
} from '@Types/tournamentTypes';

type TierReport =
  | {
      tierIndex: number;
      preferenceReport: ReturnType<typeof resolveDrawPositions>['report'];
      participantsWithoutPreferences: string[];
    }
  | { tierIndex: number; randomAssignment: number };

// Resolving a subset of tiers leaves rows for the other entrants without an assigned position.
type DraftReportRow = Omit<NonNullable<DraftState['transparencyReport']>[number], 'assignedPosition'> & {
  assignedPosition: number | undefined;
};

type ResolveDraftPositionsArgs = {
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  random?: () => number;
  applyResults?: boolean;
  tierIndex?: number;
  event?: Event;
};

export function resolveDraftPositions({
  tournamentRecord,
  drawDefinition,
  applyResults = true,
  tierIndex: targetTierIndex,
  random,
  event,
}: ResolveDraftPositionsArgs): ResultType & {
  transparencyReport?: ReturnType<typeof buildTransparencyReport>;
  drawPositionResolutions?: Record<number, string>;
  tierReports?: unknown[];
} {
  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };

  const storedDraftState: DraftState | undefined = firstClassOrExtension({
    element: drawDefinition,
    attribute: 'draftState',
    name: DRAFT_STATE,
  });
  if (!storedDraftState) return { error: NOT_FOUND, info: 'No active draft found' };
  // Every resolution works on a COPY. The tiers are marked resolved as they are worked: marking the stored ones would
  // change the record before a later refusal, and a preview would make the real resolution skip every previewed tier.
  // The copy is written back only once every placement has been made.
  const draftState: DraftState = makeDeepCopy(storedDraftState, false, true);
  if (draftState.status === 'COMPLETED') return { error: INVALID_VALUES, info: 'Draft is already complete' };

  const structureId = draftState.structureId;
  const { structure } = findStructure({ drawDefinition, structureId });
  if (!structure) return { error: NOT_FOUND, info: 'Structure not found' };

  const { positionAssignments } = getPositionAssignments({ drawDefinition, structureId });
  if (!positionAssignments) return { error: NOT_FOUND, info: 'No position assignments' };

  const tierValidation = validateTargetTier({ draftState, targetTierIndex });
  if (tierValidation?.error) return tierValidation;

  // deep copy so working mutations don't affect the actual draw structure
  const workingAssignments = positionAssignments.map((a) => ({ ...a }));

  // resolve tiers sequentially — earlier tiers get priority
  const allResolutions: Record<number, string> = {};
  const tierReports: TierReport[] = [];

  for (let tierIndex = 0; tierIndex < draftState.tiers.length; tierIndex++) {
    const tier = draftState.tiers[tierIndex];
    if (tier.resolved) continue;
    if (targetTierIndex !== undefined && tierIndex !== targetTierIndex) continue;

    const tierResult = resolveTier({
      draftState,
      tier,
      tierIndex,
      workingAssignments,
      allResolutions,
      tierReports,
      random,
    });
    if (tierResult?.error) return tierResult;
    tier.resolved = true;
  }

  // build transparency report
  const transparencyReport = buildTransparencyReport(draftState, allResolutions);

  if (applyResults) {
    // every placement is checked against the record before the first one is written
    const refusal = placementRefusal({ allResolutions, tournamentRecord, drawDefinition, structureId, event });
    if (refusal) return refusal;

    const result = applyResolutions({
      allResolutions,
      tournamentRecord,
      drawDefinition,
      structureId,
      draftState,
      transparencyReport,
      event,
    });
    if (result) return result;
  }

  return { ...SUCCESS, drawPositionResolutions: allResolutions, tierReports, transparencyReport };
}

function validateTargetTier({
  draftState,
  targetTierIndex,
}: {
  draftState: DraftState;
  targetTierIndex?: number;
}): { error?: ErrorType; info?: string } | undefined {
  if (targetTierIndex === undefined) return undefined;

  // a fractional index passes a bounds check but names no tier
  if (!Number.isInteger(targetTierIndex) || targetTierIndex < 0 || targetTierIndex >= draftState.tiers.length) {
    return { error: INVALID_VALUES, info: 'Invalid tier index' };
  }
  if (draftState.tiers[targetTierIndex].resolved) {
    return { error: INVALID_VALUES, info: 'Tier already resolved' };
  }
  for (let i = 0; i < targetTierIndex; i++) {
    if (!draftState.tiers[i].resolved) {
      return { error: INVALID_VALUES, info: `Tier ${i + 1} must be resolved first` };
    }
  }
  return undefined;
}

function resolveTier({
  draftState,
  tier,
  tierIndex,
  workingAssignments,
  allResolutions,
  tierReports,
  random,
}: {
  draftState: DraftState;
  tier: DraftTier;
  tierIndex: number;
  workingAssignments: PositionAssignment[];
  allResolutions: Record<number, string>;
  tierReports: TierReport[];
  random?: () => number;
}): { error: ErrorType; info: string } | undefined {
  // compute currently unassigned positions from working copy
  const currentlyUnassigned = new Set(
    workingAssignments.filter((a) => !a.participantId && !a.bye && !a.qualifier).map((a) => a.drawPosition),
  );

  // a tier is resolved only when every entrant in it is placed: one with more entrants than free positions is refused
  // rather than marked resolved with entrants left out
  if (tier.participantIds.length > currentlyUnassigned.size) {
    return {
      error: INVALID_VALUES,
      info: `Tier ${tierIndex + 1} has ${tier.participantIds.length} entrants and ${currentlyUnassigned.size} unassigned positions`,
    };
  }

  // build participantFactors for this tier, filtering preferences to only include
  // currently unassigned positions (resolveDrawPositions doesn't do this internally)
  const participantsWithPreferences: Record<string, { preferences: number[] }> = {};
  const participantsWithoutPreferences: string[] = [];

  for (const participantId of tier.participantIds) {
    const prefs = draftState.preferences[participantId];
    const validPrefs = prefs?.filter((p: number) => currentlyUnassigned.has(p));
    if (validPrefs?.length) {
      participantsWithPreferences[participantId] = { preferences: validPrefs };
    } else {
      participantsWithoutPreferences.push(participantId);
    }
  }

  // resolve participants who submitted preferences
  if (Object.keys(participantsWithPreferences).length) {
    // the caller's random source decides contested positions, so a preview with the same source is reproducible
    const { drawPositionResolutions, report } = resolveDrawPositions({
      positionAssignments: workingAssignments,
      participantFactors: participantsWithPreferences,
      random,
    });

    if (drawPositionResolutions) {
      for (const [dp, pid] of Object.entries(drawPositionResolutions)) {
        allResolutions[Number(dp)] = pid;
        const assignment = workingAssignments.find((a) => a.drawPosition === Number(dp));
        if (assignment) assignment.participantId = pid;
      }
    }

    tierReports.push({ tierIndex, preferenceReport: report, participantsWithoutPreferences });
  }

  // participants without preferences get random placement
  if (participantsWithoutPreferences.length) {
    const unassigned = workingAssignments
      .filter((a) => !a.participantId && !a.bye && !a.qualifier)
      .map((a) => a.drawPosition);

    const rng = random ?? randomSource();
    const shuffled = [...unassigned].sort(() => rng() - 0.5);
    // the entrant count was checked against the free positions above, so every entrant here is placed
    for (let i = 0; i < participantsWithoutPreferences.length; i++) {
      const dp = shuffled[i];
      const pid = participantsWithoutPreferences[i];
      allResolutions[dp] = pid;
      const assignment = workingAssignments.find((a) => a.drawPosition === dp);
      if (assignment) assignment.participantId = pid;
    }

    tierReports.push({ tierIndex, randomAssignment: participantsWithoutPreferences.length });
  }
  return undefined;
}

function placementRefusal({
  allResolutions,
  tournamentRecord,
  drawDefinition,
  structureId,
  event,
}: {
  allResolutions: Record<number, string>;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  structureId: string;
  event?: Event;
}) {
  for (const [drawPosition, participantId] of Object.entries(allResolutions)) {
    const refusal = drawPositionAssignmentRefusal({
      drawPosition: Number(drawPosition),
      tournamentRecord: tournamentRecord!,
      participantId,
      drawDefinition,
      structureId,
      event,
    });
    if (refusal) return { ...refusal, context: { drawPosition: Number(drawPosition), participantId } };
  }
  return undefined;
}

function applyResolutions({
  allResolutions,
  tournamentRecord,
  drawDefinition,
  structureId,
  draftState,
  transparencyReport,
  event,
}: {
  allResolutions: Record<number, string>;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  structureId: string;
  draftState: Omit<DraftState, 'transparencyReport'> & { transparencyReport?: DraftReportRow[] };
  transparencyReport: DraftReportRow[];
  event?: Event;
}): any {
  // each placement was checked before this loop, so a refusal here is not expected; it is returned as the error of the
  // whole resolution, and the draft is not recorded as resolved
  for (const [drawPosition, participantId] of Object.entries(allResolutions)) {
    const result = assignPosition({
      drawPosition: Number(drawPosition),
      participantId: participantId,
      tournamentRecord: tournamentRecord!,
      drawDefinition,
      structureId,
      event,
    });
    if (result.error) return { ...result, context: { drawPosition: Number(drawPosition), participantId } };
  }

  // update unassigned positions to reflect placements
  const resolvedPositions = new Set(Object.keys(allResolutions).map(Number));
  draftState.unassignedDrawPositions = (draftState.unassignedDrawPositions ?? []).filter(
    (p: number) => !resolvedPositions.has(p),
  );

  storeTierResolutions({ draftState, allResolutions });

  // mark COMPLETE only when all tiers are resolved
  const allResolved = draftState.tiers.every((t) => t.resolved);
  if (allResolved) {
    draftState.status = 'COMPLETED';
    draftState.resolvedAt = nowIso();
    draftState.transparencyReport = transparencyReport;
  }

  setFirstClassOrExtension({
    element: drawDefinition,
    attribute: 'draftState',
    name: DRAFT_STATE,
    value: draftState,
  });

  return undefined;
}

function storeTierResolutions({
  draftState,
  allResolutions,
}: {
  draftState: Pick<DraftState, 'tiers' | 'preferences'>;
  allResolutions: Record<number, string>;
}) {
  const participantPositions: Record<string, number> = {};
  for (const [dp, pid] of Object.entries(allResolutions)) {
    participantPositions[pid] = Number(dp);
  }
  for (const tier of draftState.tiers) {
    if (!tier.resolved || tier.resolutions) continue;
    const tierResolutions: Record<string, { assignedPosition: number; preferenceMatch: number | null }> = {};
    for (const participantId of tier.participantIds) {
      const assignedPosition = participantPositions[participantId];
      if (assignedPosition === undefined) continue;
      const preferences = draftState.preferences[participantId] ?? [];
      const prefIdx = preferences.indexOf(assignedPosition);
      tierResolutions[participantId] = {
        assignedPosition,
        preferenceMatch: prefIdx >= 0 ? prefIdx + 1 : null,
      };
    }
    tier.resolutions = tierResolutions;
  }
}

function buildTransparencyReport(
  draftState: any,
  resolutions: Record<number, string>,
): { participantId: string; preferences: number[]; assignedPosition: number; preferenceMatch: number | null }[] {
  const report: any[] = [];

  // invert resolutions: participantId → drawPosition. Tiers resolved by an earlier call keep their positions in their
  // stored resolutions, so the final report covers every tier, not only those resolved by this call.
  const participantPositions: Record<string, number> = {};
  for (const tier of draftState.tiers) {
    for (const [pid, resolution] of Object.entries<any>(tier.resolutions ?? {})) {
      participantPositions[pid] = resolution.assignedPosition;
    }
  }
  for (const [dp, pid] of Object.entries(resolutions)) {
    participantPositions[pid] = Number(dp);
  }

  for (const tier of draftState.tiers) {
    for (const participantId of tier.participantIds) {
      const preferences = draftState.preferences[participantId] ?? [];
      const assignedPosition = participantPositions[participantId];
      const preferenceIndex = preferences.indexOf(assignedPosition);
      report.push({
        participantId,
        preferences,
        assignedPosition,
        preferenceMatch: preferenceIndex >= 0 ? preferenceIndex + 1 : null, // 1-indexed: got 1st, 2nd, 3rd pref or null
      });
    }
  }

  return report;
}
