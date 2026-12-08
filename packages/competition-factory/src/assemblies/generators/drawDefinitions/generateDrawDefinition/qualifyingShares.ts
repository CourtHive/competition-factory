import { getAvailableQualifyingTargets } from '@Query/drawDefinition/getAvailableQualifyingTargets';
import { resolveRoundTarget, sortByRoundTarget } from '@Helpers/entries/qualifyingRoundTargets';
import { positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { structureRoundTarget } from '@Helpers/drawTopology/qualifyingSiblings';
import { getQualifiersCount } from '@Query/drawDefinition/getQualifiersCount';
import { getStageEntries } from '@Query/drawDefinition/stageGetter';
import { decorateResult } from '@Functions/global/decorateResult';
import { getScaledEntries } from '@Query/event/getScaledEntries';
import { getParticipantId } from '@Functions/global/extractors';
import { splitEntries } from '@Helpers/entries/splitEntries';
import { shuffleArray } from '@Tools/arrays';

// constants and types
import { QualifyingProfile, ResultType, ScaleAttributes } from '@Types/factoryTypes';
import type { DrawDefinition, Structure, Tournament } from '@Types/tournamentTypes';
import { DIRECT_ENTRY_STATUSES } from '@Constants/entryStatusConstants';
import { SPLIT_SHUTTLE } from '@Constants/flightConstants';
import {
  INSUFFICIENT_DRAW_POSITIONS,
  INVALID_PARTICIPANT_IDS,
  INVALID_VALUES,
  MISSING_VALUE,
  QUALIFYING_CAPACITY_EXCEEDED,
} from '@Constants/errorConditionConstants';
import {
  MAIN,
  QUALIFYING,
  QUALIFYING_GROUP_OPERATOR,
  QUALIFYING_GROUP_RANDOM,
  QUALIFYING_GROUP_SEEDED,
  qualifyingGroupMethods,
} from '@Constants/drawDefinitionConstants';

/** What one parallel qualifying structure is positioned with: its share of the pool, or nobody (OPERATOR). */
export type QualifyingShare = {
  /** the pool's participants that are not this structure's: hidden from it while it is positioned */
  excludedIds: Set<string>;
  participantIds: string[];
  operator?: boolean;
};

export type QualifyingSharesArgs = {
  qualifyingProfiles: QualifyingProfile[];
  drawDefinition: DrawDefinition;
  qualifyingGroupMethod?: string;
  scaleAttributes?: ScaleAttributes;
  tournamentRecord?: Tournament;
  qualifyingOnly?: boolean;
  random?: () => number;
  splitMethod?: string;
};

/** a profile and its index in `sortByRoundTarget` order: the same profile object may be given twice */
type IndexedProfile = { profile: QualifyingProfile; index: number };

type RoundArgs = QualifyingSharesArgs & {
  shares: Map<string, QualifyingShare>;
  profileStructureIds: Map<number, string[]>;
  profiles: IndexedProfile[];
  roundTarget: number;
};

const stack = 'qualifyingGeneration';

/**
 * Qualifying profiles that share a roundTarget are parallel qualifying structures: they share that round's qualifying
 * pool, and each is positioned with its own share of it. A structure's share is who is positioned in it; nothing else
 * records it. Every refusal is returned before anything is positioned.
 *
 * Returns each parallel structure's share, by structureId, and the structureIds of each parallel profile (keyed by its
 * index in `sortByRoundTarget` order) by stageSequence.
 */
export function getQualifyingShares(params: QualifyingSharesArgs): ResultType & {
  profileStructureIds?: Map<number, string[]>;
  shares?: Map<string, QualifyingShare>;
} {
  const method = params.qualifyingGroupMethod;
  if (method !== undefined && !qualifyingGroupMethods.includes(method))
    return decorateResult({ result: { error: INVALID_VALUES }, context: { qualifyingGroupMethod: method }, stack });

  const byRound = new Map<number, IndexedProfile[]>();
  sortByRoundTarget(params.qualifyingProfiles).forEach((profile, index) => {
    const roundTarget = resolveRoundTarget(profile);
    byRound.set(roundTarget, [...(byRound.get(roundTarget) ?? []), { profile, index }]);
  });

  const shares = new Map<string, QualifyingShare>();
  const profileStructureIds = new Map<number, string[]>();
  for (const [roundTarget, profiles] of byRound) {
    if (profiles.length < 2) continue;
    const result = roundShares({ ...params, shares, profileStructureIds, profiles, roundTarget });
    if (result.error) return result;
  }
  return { shares, profileStructureIds };
}

function roundShares(params: RoundArgs): ResultType {
  const { drawDefinition, profiles, roundTarget } = params;

  const capacityResult = checkRoundCapacity(params);
  if (capacityResult.error) return capacityResult;

  // the structures generated for each profile, by stageSequence: the most recent ones at this roundTarget
  const sequencesCount = Math.max(...profiles.map(({ profile }) => profile.structureProfiles?.length ?? 0));
  for (let stageSequence = 1; stageSequence <= sequencesCount; stageSequence++) {
    const withSequence = profiles.filter(({ profile }) => (profile.structureProfiles?.length ?? 0) >= stageSequence);
    const siblings = (drawDefinition.structures ?? []).filter(
      (structure) =>
        structure.stage === QUALIFYING &&
        (structure.stageSequence ?? 1) === stageSequence &&
        structureRoundTarget(structure) === roundTarget,
    );
    const generated = siblings.slice(-withSequence.length);
    withSequence.forEach(({ index }, ordinal) => {
      const structureIds = params.profileStructureIds.get(index) ?? [];
      structureIds[stageSequence - 1] = generated[ordinal]?.structureId;
      params.profileStructureIds.set(index, structureIds);
    });
  }

  const poolAt = (stageSequence: number) =>
    getStageEntries({
      entryStatuses: DIRECT_ENTRY_STATUSES,
      stage: QUALIFYING,
      drawDefinition,
      stageSequence,
      roundTarget,
    })
      .map(getParticipantId)
      .filter((participantId, index, ids) => ids.indexOf(participantId) === index);
  const roundPool = new Set(Array.from({ length: sequencesCount }, (_, index) => poolAt(index + 1)).flat());

  // a profile's participantIds must be the round's qualifying entries, each named by one profile only
  const named = profiles.flatMap(({ profile }) => profile.participantIds ?? []);
  const invalid = named.filter((participantId) => !roundPool.has(participantId));
  if (invalid.length)
    return decorateResult({ result: { error: INVALID_PARTICIPANT_IDS }, context: { participantIds: invalid }, stack });
  const repeated = named.filter((participantId, index) => named.indexOf(participantId) !== index);
  if (repeated.length)
    return decorateResult({ result: { error: INVALID_PARTICIPANT_IDS }, context: { participantIds: repeated }, stack });

  for (let stageSequence = 1; stageSequence <= sequencesCount; stageSequence++) {
    const result = sequenceShares({ ...params, stageSequence, pool: poolAt(stageSequence), named: new Set(named) });
    if (result.error) return result;
  }
  return {};
}

/** The qualifiers the round's structures send together must fit the positions entering that MAIN round. */
function checkRoundCapacity({ drawDefinition, qualifyingOnly, roundTarget }: RoundArgs): ResultType {
  const main = drawDefinition.structures?.find(({ stage, stageSequence }) => stage === MAIN && stageSequence === 1);
  if (!main || qualifyingOnly) return {};
  const { targets } = getAvailableQualifyingTargets({ drawDefinition, structureId: main.structureId });
  const target = targets?.find(({ roundNumber }) => roundNumber === roundTarget);
  if (!target || target.promisedQualifiers <= target.drawPositionsCount) return {};
  return decorateResult({
    result: { error: QUALIFYING_CAPACITY_EXCEEDED },
    context: { roundTarget, qualifiersCount: target.promisedQualifiers, drawPositionsCount: target.drawPositionsCount },
    stack,
  });
}

/** A structure's places for entries: its positions less those its inbound qualifiers take. */
function entryCapacity(drawDefinition: DrawDefinition, structure: Structure): number {
  const positions = [structure, ...(structuresOf(structure) ?? [])].flatMap(
    (member) => positionAssignmentsOf(member) ?? [],
  ).length;
  const { qualifiersCount = 0 } = getQualifiersCount({ drawDefinition, structureId: structure.structureId });
  return Math.max(0, positions - qualifiersCount);
}

function sequenceShares(params: RoundArgs & { stageSequence: number; pool: string[]; named: Set<string> }): ResultType {
  const { drawDefinition, profiles, stageSequence, pool, named, shares } = params;
  const parallel = profiles
    .map(({ profile, index }) => {
      const structureId = params.profileStructureIds.get(index)?.[stageSequence - 1];
      const structure = drawDefinition.structures?.find((s) => s.structureId === structureId);
      return structure && { profile, structure, capacity: entryCapacity(drawDefinition, structure) };
    })
    .filter((member): member is { profile: QualifyingProfile; structure: Structure; capacity: number } => !!member);
  if (parallel.length < 2) return {};

  const poolIds = new Set(pool);
  const assigned = new Map<string, string[]>();
  for (const { profile, structure, capacity } of parallel) {
    if (!profile.participantIds) continue;
    const participantIds = profile.participantIds.filter((participantId) => poolIds.has(participantId));
    if (participantIds.length > capacity)
      return decorateResult({
        result: { error: INSUFFICIENT_DRAW_POSITIONS },
        context: {
          structureId: structure.structureId,
          entriesCount: participantIds.length,
          drawPositionsCount: capacity,
        },
        stack,
      });
    assigned.set(structure.structureId, participantIds);
  }

  const free = parallel.filter(({ profile }) => !profile.participantIds);
  const remaining = pool.filter((participantId) => !named.has(participantId));
  const method =
    params.qualifyingGroupMethod ?? (params.scaleAttributes ? QUALIFYING_GROUP_SEEDED : QUALIFYING_GROUP_RANDOM);
  const operator = method === QUALIFYING_GROUP_OPERATOR;

  if (free.length && !operator) {
    const capacities = free.map(({ capacity }) => capacity);
    const split = splitPool({ ...params, method, remaining, capacities, free });
    if (split.error) return split;
    free.forEach(({ structure }, index) => assigned.set(structure.structureId, split.groups?.[index] ?? []));
  }

  for (const { structure } of parallel) {
    const participantIds = assigned.get(structure.structureId) ?? [];
    const own = new Set(participantIds);
    shares.set(structure.structureId, {
      excludedIds: new Set(pool.filter((participantId) => !own.has(participantId))),
      operator: operator && !assigned.has(structure.structureId),
      participantIds,
    });
  }
  return {};
}

type SplitPoolArgs = RoundArgs & {
  free: { profile: QualifyingProfile; structure: Structure; capacity: number }[];
  stageSequence: number;
  capacities: number[];
  remaining: string[];
  method: string;
};

function splitPool(params: SplitPoolArgs): ResultType & { groups?: string[][] } {
  const { scaleAttributes, tournamentRecord, random, remaining, capacities, free, stageSequence, method } = params;
  const groupsCount = free.length;
  if (method === QUALIFYING_GROUP_SEEDED && !scaleAttributes)
    return decorateResult({ result: { error: MISSING_VALUE }, info: 'SEEDED requires scaleAttributes', stack });

  const scaledIds =
    scaleAttributes && tournamentRecord
      ? (
          getScaledEntries({
            entries: (params.drawDefinition.entries ?? []).filter(
              ({ participantId, entryStage }) => entryStage === QUALIFYING && remaining.includes(participantId),
            ),
            stage: QUALIFYING,
            tournamentRecord,
            scaleAttributes,
          }).scaledEntries ?? []
        ).map(getParticipantId)
      : [];

  let groups: string[][];
  let overflow: string[];
  if (method === QUALIFYING_GROUP_SEEDED) {
    const unscaled = shuffleArray(
      remaining.filter((participantId) => !scaledIds.includes(participantId)),
      random,
    );
    ({ groups, overflow } = splitEntries({
      splitMethod: params.splitMethod ?? SPLIT_SHUTTLE,
      entries: [...scaledIds, ...unscaled],
      groupsCount,
      capacities,
    }));
  } else {
    // RANDOM: the seeds are dealt first, one structure after another, so no two structures' seeds meet early
    const seedsCounts = free.map(({ profile, capacity }) =>
      Math.min(capacity, profile.structureProfiles?.[stageSequence - 1]?.seedsCount ?? 0),
    );
    const seedIds = scaledIds.slice(
      0,
      seedsCounts.reduce((sum, count) => sum + count, 0),
    );
    const seeds = splitEntries({ entries: seedIds, groupsCount, splitMethod: SPLIT_SHUTTLE, capacities: seedsCounts });
    const rest = shuffleArray(
      remaining.filter((participantId) => !seedIds.includes(participantId)),
      random,
    );
    const others = splitEntries({
      capacities: capacities.map((capacity, index) => capacity - seeds.groups[index].length),
      splitMethod: SPLIT_SHUTTLE,
      entries: rest,
      groupsCount,
    });
    groups = seeds.groups.map((group, index) => [...group, ...others.groups[index]]);
    overflow = others.overflow;
  }

  if (overflow.length)
    return decorateResult({
      result: { error: INSUFFICIENT_DRAW_POSITIONS },
      context: {
        drawPositionsCount: capacities.reduce((sum, capacity) => sum + capacity, 0),
        entriesCount: remaining.length,
        roundTarget: params.roundTarget,
        stageSequence,
      },
      stack,
    });
  return { groups };
}
