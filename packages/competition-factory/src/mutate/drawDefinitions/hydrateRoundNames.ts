import { getMappedStructureMatchUps, getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { getRoundContextProfile } from '@Query/matchUps/getRoundContextProfile';
import { structuresOf } from '@Helpers/drawTopology/structureMembers';

// constants and types
import type { DrawDefinition, MatchUp, Structure } from '@Types/tournamentTypes';
import { POLICY_TYPE_ROUND_NAMING } from '@Constants/policyConstants';
import type { PolicyDefinitions } from '@Types/factoryTypes';

export function hydrateRoundNames(params: { drawDefinition: DrawDefinition; appliedPolicies?: PolicyDefinitions }) {
  const { drawDefinition, appliedPolicies } = params;
  const roundNamingPolicy = appliedPolicies?.[POLICY_TYPE_ROUND_NAMING];
  const matchUpsMap = getMatchUpsMap({ drawDefinition });
  drawDefinition.structures?.forEach((structure) => {
    const matchUps = getMappedStructureMatchUps({
      structureId: structure.structureId,
      matchUpsMap,
    });
    const result = getRoundContextProfile({
      roundNamingPolicy,
      drawDefinition,
      structure,
      matchUps,
    });
    const { roundNamingProfile, roundProfile } = result;

    // account for structures within structures (round robins)
    const structures: Structure[] = structuresOf(structure) ?? [structure];
    structures.forEach((itemStructure) => {
      ((itemStructure as Structure & { matchUps?: MatchUp[] }).matchUps ?? []).forEach((matchUp) => {
        const roundNumber = matchUp?.roundNumber?.toString() as `${number}` | undefined;
        if (roundNumber) {
          const roundName = roundNamingProfile?.[roundNumber]?.roundName;
          const abbreviatedRoundName = roundNamingProfile?.[roundNumber]?.abbreviatedRoundName;
          const feedRound = roundProfile?.[roundNumber]?.feedRound;
          Object.assign(matchUp, {
            abbreviatedRoundName,
            feedRound,
            roundName,
          });
        }
      });
    });
  });

  return { drawDefinition };
}
