import { overlap, unique } from '@Tools/arrays';

// constants and types
import type { DrawDefinition, DrawLink, Structure } from '@Types/tournamentTypes';
import { StructureProfile } from '@Types/factoryTypes';
import {
  BOTTOM_UP,
  DRAW,
  QUALIFYING,
  RANDOM,
  TOP_DOWN,
  VOLUNTARY_CONSOLATION,
  WATERFALL,
} from '@Constants/drawDefinitionConstants';

/**
 * return an array of arrays of grouped structureIds => structureGroups
 * the expectation is that all structures within a drawDefintion are linked
 * return a boolean whether this condition is met => allSructuresLinked
 */
export function getStructureGroups({ drawDefinition }: { drawDefinition: DrawDefinition }): {
  sourceStructureIds: { [key: string]: string[] };
  hasDrawFeedProfile: { [key: string]: boolean }; // denotes placement is by DRAW, e.g. manually placed qualifiers
  structureProfiles: { [key: string]: StructureProfile };
  allStructuresLinked: boolean;
  structureGroups: string[][];
  maxQualifyingDepth: number;
} {
  const structures = drawDefinition.structures ?? [];
  const links = drawDefinition.links ?? [];

  const structureProfiles = new Map<string, StructureProfile>();

  const initStructureProfile = (structureId: string) => {
    const profile =
      structureProfiles.get(structureId) ??
      (structureProfiles.set(structureId, {
        drawSources: [],
        drawTargets: [],
        progeny: [],
        sources: [],
        targets: [],
      }) &&
        structureProfiles.get(structureId));

    if (profile && !profile?.stage) {
      const structure = structures.find((structure) => structure.structureId === structureId);
      profile.stage = structure?.stage;
    }

    return profile;
  };

  const sourceStructureIds: Record<string, string[]> = {};
  const hasDrawFeedProfile: Record<string, boolean> = {};
  const linkedStructureIds = processLinks({ links, initStructureProfile, sourceStructureIds, hasDrawFeedProfile });

  enrichProfilesWithRootStageAndProgeny(structureProfiles);

  const maxQualifyingDepth = calculateMaxQualifyingDepth(structureProfiles);

  // merge the linked pairs into connected groups, in the order their first link appears; disconnected linked
  // structures form separate groups rather than one group plus singletons
  const linkedGroups: string[][] = [];
  for (const pair of linkedStructureIds) {
    const touching = linkedGroups.filter((group) => overlap(group, pair));
    const merged = unique([...touching.flat(), ...pair]);
    const firstIndex = touching.length ? linkedGroups.indexOf(touching[0]) : linkedGroups.length;
    for (const group of touching) linkedGroups.splice(linkedGroups.indexOf(group), 1);
    linkedGroups.splice(Math.min(firstIndex, linkedGroups.length), 0, merged);
  }

  const allLinkStructuresLinked = linkedGroups.length <= 1;

  // if a drawDefinition contains no links then no structure groups will exist
  const structureGroups = linkedGroups.map((group) => [...group]);

  // the same groups; structures added below exclude VOLUNTARY_CONSOLATION
  const linkCheck: string[][] = linkedGroups.map((group) => [...group]);

  // iterate through all structures to add missing structureIds
  addMissingStructures({ structures, structureGroups, linkCheck });

  const allStructuresLinked = allLinkStructuresLinked && linkCheck.length === 1;

  if (!links?.length && structures.length === 1) {
    initStructureProfile(structures[0].structureId);
  }

  return {
    structureProfiles: Object.fromEntries(structureProfiles),
    allStructuresLinked,
    maxQualifyingDepth,
    sourceStructureIds,
    hasDrawFeedProfile,
    structureGroups,
  };
}

function processLinks({
  links,
  initStructureProfile,
  sourceStructureIds,
  hasDrawFeedProfile,
}: {
  links: DrawLink[];
  initStructureProfile: (structureId: string) => StructureProfile | undefined;
  sourceStructureIds: Record<string, string[]>;
  hasDrawFeedProfile: Record<string, boolean>;
}) {
  return links.map((link) => {
    const sourceId = link.source.structureId;
    const targetId = link.target.structureId;

    const sourceProfile = initStructureProfile(sourceId);
    const targetProfile = initStructureProfile(targetId);
    if ([BOTTOM_UP, TOP_DOWN, RANDOM, WATERFALL].includes(link.target.feedProfile)) {
      sourceProfile?.targets.push(targetId);
      targetProfile?.sources.push(sourceId);
    } else if (link.target.feedProfile === DRAW) {
      targetProfile?.drawSources.push(sourceId);
      sourceProfile?.drawTargets.push(targetId);
    }

    hasDrawFeedProfile[targetId] = hasDrawFeedProfile[targetId] || link.target.feedProfile === DRAW;
    sourceStructureIds[targetId] = unique([...(sourceStructureIds[targetId] ?? []), sourceId]).filter(Boolean);

    return [link.source.structureId, link.target.structureId];
  });
}

function enrichProfilesWithRootStageAndProgeny(structureProfiles: Map<string, StructureProfile>) {
  for (const structureId of structureProfiles.keys()) {
    const profile = structureProfiles.get(structureId);
    if (!profile) continue;

    resolveRootStage(profile, structureProfiles);
    resolveProgeny(profile, structureProfiles);
  }
}

function resolveRootStage(profile: StructureProfile, structureProfiles: Map<string, StructureProfile>) {
  // a copy: popping the stored list would empty the profile's targets
  const sourceIds = [...(profile.targets ?? [])];
  const visited = new Set<string>();
  while (sourceIds.length) {
    const sourceId = sourceIds.pop();
    if (!sourceId || visited.has(sourceId)) continue;
    visited.add(sourceId);
    const sourceProfile = structureProfiles.get(sourceId);
    if (sourceProfile?.targets?.length) {
      sourceIds.push(...sourceProfile.targets);
    } else if (sourceProfile) {
      profile.rootStage = sourceProfile.stage;
    }
  }
  profile.rootStage ??= profile.stage;
}

function resolveProgeny(profile: StructureProfile, structureProfiles: Map<string, StructureProfile>) {
  if (profile.targets?.length) return;
  // a copy: popping the stored list would empty the profile's sources
  const targetIds = [...(profile.sources ?? [])];
  const visited = new Set<string>();
  while (targetIds.length) {
    const targetId = targetIds.pop();
    if (!targetId || visited.has(targetId)) continue;
    visited.add(targetId);
    const targetProfile = structureProfiles.get(targetId);
    if (targetProfile?.sources?.length) {
      for (const id of targetProfile.sources) {
        if (!profile.progeny?.includes(id)) profile.progeny?.push(id);
      }
      targetIds.push(...targetProfile.sources);
    }
  }
}

function calculateMaxQualifyingDepth(structureProfiles: Map<string, StructureProfile>): number {
  let maxQualifyingDepth = 0;
  for (const structureId of structureProfiles.keys()) {
    const profile = structureProfiles.get(structureId);
    if (profile?.rootStage !== QUALIFYING) continue;

    const drawTargets = [profile.drawTargets?.[0]];
    let distanceFromMain = 0;
    while (drawTargets.length) {
      distanceFromMain += 1;
      const drawTarget = drawTargets.pop();
      const targetProfile = drawTarget ? structureProfiles.get(drawTarget) : undefined;
      if (targetProfile?.drawTargets?.length) {
        drawTargets.push(targetProfile.drawTargets[0]);
      }
    }
    profile.distanceFromMain = distanceFromMain;
    if (distanceFromMain > maxQualifyingDepth) maxQualifyingDepth = distanceFromMain;
  }
  return maxQualifyingDepth;
}

function addMissingStructures({
  structures,
  structureGroups,
  linkCheck,
}: {
  structures: Structure[];
  structureGroups: string[][];
  linkCheck: string[][];
}) {
  structures.forEach((structure) => {
    const { structureId, stage } = structure;
    const existingGroup = structureGroups.find((group) => {
      return group.includes(structureId);
    });
    if (!existingGroup) {
      structureGroups.push([structureId]);
      if (stage !== VOLUNTARY_CONSOLATION) linkCheck.push([structureId]);
    }
  });
}
