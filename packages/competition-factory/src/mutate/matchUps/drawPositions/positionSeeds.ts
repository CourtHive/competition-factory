import { POLICY_TYPE_AVOIDANCE, POLICY_TYPE_SEEDING } from '@Constants/policyConstants';
import { getValidSeedBlocks, getNextSeedBlock } from '@Query/drawDefinition/seedGetter';
import { getAttributeGroupings } from '@Query/participants/getAttributeGrouping';
import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { assignDrawPosition } from './positionAssignment';
import { findStructure } from '@Acquire/findStructure';
import { generateRange } from '@Tools/arrays';

// constants and types
import { PolicyDefinitions, SeedBlock, SeedingProfile, MatchUpsMap, IdCollections } from '@Types/factoryTypes';
import { ErrorType, MISSING_DRAW_POSITION } from '@Constants/errorConditionConstants';
import { DrawDefinition, Event, SeedingProfileUnion, Structure, Tournament } from '@Types/tournamentTypes';
import { HydratedMatchUp, HydratedParticipant } from '@Types/hydrated';
import type { SeedBlockInfo } from '@Query/drawDefinition/seedGetter';
import { GROUP, PAIR, TEAM } from '@Constants/participantConstants';
import { SUCCESS } from '@Constants/resultConstants';

type PositionSeedBlocksArgs = {
  inContextDrawMatchUps?: HydratedMatchUp[];
  participants?: HydratedParticipant[];
  appliedPolicies?: PolicyDefinitions;
  provisionalPositioning?: boolean;
  tournamentRecord?: Tournament;
  validSeedBlocks?: SeedBlock[];
  seedingProfile?: SeedingProfile | SeedingProfileUnion;
  drawDefinition: DrawDefinition;
  matchUpsMap?: MatchUpsMap;
  random?: () => number;
  structure?: Structure;
  groupsCount?: number;
  structureId?: string;
  seedBlockInfo?: SeedBlockInfo;
  event?: Event;
};
export function positionSeedBlocks({
  provisionalPositioning,
  inContextDrawMatchUps,
  tournamentRecord,
  appliedPolicies,
  validSeedBlocks,
  drawDefinition,
  seedingProfile,
  seedBlockInfo,
  participants,
  groupsCount,
  structureId,
  matchUpsMap,
  structure,
  random,
  event,
}: PositionSeedBlocksArgs) {
  const seedPositions: number[] = [];
  const errors: ErrorType[] = [];
  let placedSeedBlocks = 0;

  if (!structure) ({ structure } = findStructure({ drawDefinition, structureId }));
  if (!structureId) structureId = structure?.structureId;

  appliedPolicies ??= getAppliedPolicies({ drawDefinition }).appliedPolicies;
  if (!validSeedBlocks) {
    const result =
      structure &&
      getValidSeedBlocks({
        provisionalPositioning,
        appliedPolicies,
        drawDefinition,
        seedingProfile,
        structure,
        random,
      });
    if (result?.error) errors.push(result.error);
    validSeedBlocks = result?.validSeedBlocks;
  }

  groupsCount = groupsCount ?? validSeedBlocks?.length ?? 0;

  generateRange(0, groupsCount).forEach(() => {
    if (placedSeedBlocks < (groupsCount || 0)) {
      const result = positionSeedBlock({
        provisionalPositioning,
        inContextDrawMatchUps,
        tournamentRecord,
        drawDefinition,
        seedingProfile,
        seedBlockInfo,
        participants,
        structureId,
        matchUpsMap,
        random,
        event,
      });
      if (result?.success) {
        placedSeedBlocks++;
        seedPositions.push(...(result.seedPositions ?? []));
      }
      if (result.error) {
        errors.push(result.error);
      }
    }
  });

  // one ErrorType, never an array (see destroyPairEntries); every block's failure is in context
  if (errors.length) return { error: errors[0], context: { seedPositionErrors: errors } };
  return { ...SUCCESS, seedPositions };
}

function positionSeedBlock({
  provisionalPositioning,
  inContextDrawMatchUps,
  tournamentRecord,
  drawDefinition,
  seedingProfile,
  seedBlockInfo,
  participants,
  structureId,
  matchUpsMap,
  random,
  event,
}: PositionSeedBlocksArgs): { success?: boolean; error?: ErrorType; seedPositions?: number[] } {
  const { appliedPolicies } = getAppliedPolicies({ drawDefinition });
  // seedingProfile.nonRandom (argument, else the attached seeding policy) places each seed block in order:
  // the lowest seed value takes the block's lowest drawPosition
  const profile = seedingProfile ?? appliedPolicies?.[POLICY_TYPE_SEEDING]?.seedingProfile;
  const nonRandom = typeof profile === 'object' && !!profile?.nonRandom;

  const nextSeedBlock = getNextSeedBlock({
    provisionalPositioning,
    randomize: !nonRandom,
    drawDefinition,
    seedingProfile,
    seedBlockInfo,
    structureId,
    random,
    event,
  });
  const { unplacedSeedParticipantIds } = nextSeedBlock;
  // positions are popped, so the first seed placed takes the last position
  const unfilledPositions = nonRandom
    ? nextSeedBlock.unfilledPositions.slice().reverse()
    : nextSeedBlock.unfilledPositions;

  const avoidance = appliedPolicies?.[POLICY_TYPE_AVOIDANCE];
  if (avoidance?.policyAttributes && participants && unplacedSeedParticipantIds?.length > 2) {
    reorderSeedsForAvoidance({
      unplacedSeedParticipantIds,
      unfilledPositions,
      policyAttributes: avoidance.policyAttributes,
      participants,
    });
  }

  const seedPositions: number[] = [];

  for (const participantId of unplacedSeedParticipantIds) {
    const drawPosition = unfilledPositions.pop();
    if (!drawPosition) return { error: MISSING_DRAW_POSITION };
    seedPositions.push(drawPosition);

    const result = assignDrawPosition({
      provisionalPositioning,
      inContextDrawMatchUps,
      tournamentRecord,
      drawDefinition,
      seedingProfile,
      participantId,
      seedBlockInfo,
      drawPosition,
      matchUpsMap,
      structureId,
      event,
    } as Parameters<typeof assignDrawPosition>[0]);

    if (!result.success) return result;
  }

  return { ...SUCCESS, seedPositions };
}

/**
 * Reorder unplacedSeedParticipantIds in-place so that seeds sharing
 * avoidance attributes (e.g. same nationality) are assigned to different
 * sections of the draw (halves, quarters, etc.).
 *
 * Since seeds are placed by popping unfilledPositions (LIFO), the LAST
 * position in unfilledPositions is assigned to the FIRST participantId.
 * We map positions to draw sections, then reorder seeds so that same-group
 * members land in different sections.
 */
function reorderSeedsForAvoidance({
  unplacedSeedParticipantIds,
  unfilledPositions,
  policyAttributes,
  participants,
}: {
  unplacedSeedParticipantIds: string[];
  unfilledPositions: number[];
  policyAttributes: any[];
  participants: HydratedParticipant[];
}) {
  // `idCollections` is REQUIRED for the `directive` rules — groups, teams and pairs.
  //
  // `getAttributeGrouping.ts` resolves a `directive` policy purely from `idCollections[directive]`,
  // so omitting it made every directive-based avoidance rule a silent no-op **for seeded players**:
  // `getAttributeGroupings` returned `{}`, no conflict groups were found, and this function returned
  // early. Measured directly — the same call with `idCollections` returns the group and its members,
  // without it returns `{}`.
  //
  // The consequence was the wrong way round from what an operator would guess: a TD who grouped a
  // coach's stable and ticked "Groups" got avoidance for the unseeded members and silence for the
  // seeds — the players most likely to share a coach, and the ones placed first.
  //
  // Built exactly as `randomUnseededSeparation` builds it, from the same `participants` array, so the
  // seeded and unseeded halves of avoidance cannot drift apart.
  const idCollections: IdCollections = {
    groupParticipants: participants
      .filter((participant) => participant.participantType === GROUP)
      .map((participant) => participant.participantId),
    teamParticipants: participants
      .filter((participant) => participant.participantType === TEAM)
      .map((participant) => participant.participantId),
    pairParticipants: participants
      .filter((participant) => participant.participantType === PAIR)
      .map((participant) => participant.participantId),
  };

  // Build attribute groupings: { "USA": ["p1", "p5"], "GBR": ["p2"] }
  const groupingsResult = getAttributeGroupings({
    targetParticipantIds: unplacedSeedParticipantIds,
    policyAttributes,
    idCollections,
    participants,
  });
  if ('error' in groupingsResult) return;

  const groupings = groupingsResult as { [key: string]: string[] };

  // Only proceed if there are groups with more than one seed
  const conflictGroups = Object.values(groupings).filter((ids) => ids.length > 1);
  if (!conflictGroups.length) return;

  // Determine draw sections based on position count
  const positionCount = unfilledPositions.length;
  if (positionCount < 2) return;

  // Map each slot index to a section: slot 0 gets position[last], slot 1 gets position[last-1], etc.
  // Section is determined by which part of the draw the position falls in
  const maxPosition = Math.max(...unfilledPositions);
  const sectionCount = Math.min(positionCount, Math.max(2, conflictGroups.length));
  const sectionSize = Math.ceil(maxPosition / sectionCount);

  const getSection = (position: number) => Math.floor((position - 1) / sectionSize);

  // Build slot-to-section map (slot i → section of unfilledPositions[positionCount - 1 - i])
  const slotSections = unplacedSeedParticipantIds.map((_, i) => {
    const position = unfilledPositions[positionCount - 1 - i];
    return position === undefined ? i : getSection(position);
  });

  // For each conflict group, try to assign members to different sections
  // by swapping their positions in the seed order.
  //
  // groupIds.length and indices.length are both guaranteed >= 2 here:
  // conflictGroups was filtered to ids.length > 1, and getAttributeGroupings
  // only emits participantIds that came from unplacedSeedParticipantIds —
  // so every groupIds member is found by indexOf.
  for (const groupIds of conflictGroups) {
    const indices = groupIds.map((id) => unplacedSeedParticipantIds.indexOf(id));

    // Check if any members are already in the same section
    const sectionsUsed = indices.map((i) => slotSections[i]);
    const hasDuplicate = sectionsUsed.length !== new Set(sectionsUsed).size;

    if (!hasDuplicate) continue;

    // Find non-group seed indices that could be swapped
    const groupIdSet = new Set(groupIds);
    const nonGroupIndices = unplacedSeedParticipantIds
      .map((id, i) => (groupIdSet.has(id) ? -1 : i))
      .filter((i) => i >= 0);

    // Greedy: for each duplicate-section member (after the first), try to find a swap partner in a different section
    const occupiedSections = new Set<number>();
    for (const idx of indices) {
      const section = slotSections[idx];
      if (!occupiedSections.has(section)) {
        occupiedSections.add(section);
        continue;
      }

      // Find a non-group index in a section not yet occupied by this group
      const swapIdx = nonGroupIndices.find((ni) => !occupiedSections.has(slotSections[ni]));

      if (swapIdx !== undefined) {
        // Swap the two seeds in the placement order
        const temp = unplacedSeedParticipantIds[idx];
        unplacedSeedParticipantIds[idx] = unplacedSeedParticipantIds[swapIdx];
        unplacedSeedParticipantIds[swapIdx] = temp;

        // Update section tracking
        const tempSection = slotSections[idx];
        slotSections[idx] = slotSections[swapIdx];
        slotSections[swapIdx] = tempSection;

        occupiedSections.add(slotSections[idx]);

        // Remove used swap target
        const ngIdx = nonGroupIndices.indexOf(swapIdx);
        if (ngIdx >= 0) nonGroupIndices.splice(ngIdx, 1);
      }
    }
  }
}
