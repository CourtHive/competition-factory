import { isLinkObject } from '@Query/drawDefinition/malformedLinks';

// constants
import { INVALID_DRAW_DEFINITION } from '@Constants/errorConditionConstants';
import { CONSOLATION, PLAY_OFF } from '@Constants/drawDefinitionConstants';
import type { DrawDefinition, Structure } from '@Types/tournamentTypes';

export function getExitProfiles({ drawDefinition }: { drawDefinition?: DrawDefinition }) {
  if (typeof drawDefinition !== 'object') return { error: INVALID_DRAW_DEFINITION };

  const exitProfiles: Record<string, string[]> = {};
  const { structures = [], links = [] } = drawDefinition ?? {};

  const stageStructures = structures.reduce<Record<string, Structure[]>>((stageStructures, structure) => {
    // a structure with no stage is grouped under the key an absent stage has always produced
    const stage = String(structure.stage);
    if (!stageStructures[stage]) {
      stageStructures[stage] = [structure];
    } else {
      stageStructures[stage].push(structure);
    }
    return stageStructures;
  }, {});

  for (const stage of Object.keys(stageStructures)) {
    // there can only be one structure per stage with stageSequence 1
    const initialStructure = stageStructures[stage].find(({ stageSequence }: Structure) => stageSequence === 1);

    if (!initialStructure) continue;

    // initial structure of each stage has exitProfile of '0'
    const { structureId } = initialStructure;
    // each structure can **potentially** have more than one exitProfile
    // a DOUBLE_ELIMINATION initialStructure is also referred to by the CONSOLATION final exitProfile
    // a CONSOLATION structure with multiple feed rounds will have multiple exitProfiles referring to it
    const exitProfile = '0';

    addExitProfiles({
      aggregator: {},
      targetRound: 0,
      exitProfiles,
      exitProfile,
      structureId,
      stage,
    });
  }

  return { exitProfiles };

  function addExitProfiles({
    exitProfiles,
    exitProfile,
    structureId,
    targetRound,
    aggregator,
    stage,
  }: {
    exitProfiles: Record<string, string[]>;
    exitProfile: string;
    structureId: string;
    targetRound: number;
    aggregator: Record<string, boolean>;
    stage: string;
  }) {
    if (!exitProfiles[structureId]) exitProfiles[structureId] = [];

    // initialStructure of CONSOLATION and PLAY_OFF do not need to be captured
    if (!(exitProfile === '0' && [CONSOLATION, PLAY_OFF].includes(stage))) exitProfiles[structureId].push(exitProfile);
    const relevantLinks = links.filter(
      // an entry that is not a link is never followed: the outcome gate refuses it (`getMalformedRoundLink`) and the
      // integrity scan reports it (INVALID_LINK); a read that met it first used to throw before either was asked
      (link: unknown) =>
        isLinkObject(link) &&
        link.source?.structureId === structureId &&
        (link.source.roundNumber ?? -1) >= targetRound, // this doesn't work for ROUND_ROBIN. Will need to use roundProfile to determine final roundNumber.
    );

    for (const link of relevantLinks) {
      const exitRound = link.source.roundNumber;
      const targetRound = link.target.roundNumber;
      const targetStructureId = link.target.structureId;
      // a link to a structure the draw does not hold routes nowhere, so it gives no exit profile; the integrity scan
      // reports it, and since that scan hydrates matchUps to judge their scores, a read that threw here took it down too
      const stage = structures.find((structure: Structure) => structure.structureId === targetStructureId)?.stage;
      if (!stage) continue;

      const fp = [stage, targetStructureId, targetRound, exitRound].join('|');
      // a link already followed (a structure fed from more than one source) is skipped, not the rest of this structure's
      // links: returning here left every later sibling link, and the structures it leads to, without an exit profile
      if (aggregator[fp]) continue;
      aggregator[fp] = true;

      addExitProfiles({
        exitProfile: `${exitProfile}-${exitRound}`,
        structureId: targetStructureId,
        exitProfiles,
        targetRound,
        aggregator,
        stage,
      });
    }
  }
}
