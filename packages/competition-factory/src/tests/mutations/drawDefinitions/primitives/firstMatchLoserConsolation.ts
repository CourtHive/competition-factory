import { initializeStructureSeedAssignments } from '@Mutate/drawDefinitions/positionGovernor/initializeSeedAssignments';
import { newDrawDefinition } from '@Assemblies/generators/drawDefinitions/newDrawDefinition';
import { TEMPLATE_SEEDING_ITF as SEEDING_POLICY } from '@courthive/competition-catalogue';
import { addDrawEntries } from '@Mutate/drawDefinitions/entryGovernor/addDrawEntries';
import { automatedPositioning } from '@Mutate/drawDefinitions/automatedPositioning';
import { assignSeed } from '@Mutate/drawDefinitions/entryGovernor/seedAssignment';
import { attachPolicies } from '@Mutate/extensions/policies/attachPolicies';
import { populateDrawTopology } from '@Tests/helpers/populateDrawTopology';
import { getDrawStructures } from '@Acquire/findStructure';
import { generateRange } from '@Tools/arrays';

// constants and fixtures
import { MAIN, FIRST_MATCH_LOSER_CONSOLATION, CONSOLATION } from '@Constants/drawDefinitionConstants';
import type { PolicyDefinitions } from '@Types/factoryTypes';
import type { Tournament } from '@Types/tournamentTypes';

// NOTE: replace all other occurrences of this function with this one

type GenerateFMLCArgs = {
  tournamentRecord?: Tournament;
  policyDefinitions?: PolicyDefinitions;
  participantsCount: number;
  seedsCount: number;
  drawSize: number;
};

export function generateFMLC(params: GenerateFMLCArgs) {
  const { tournamentRecord, policyDefinitions, participantsCount, seedsCount, drawSize } = params;
  const drawType = FIRST_MATCH_LOSER_CONSOLATION;

  const drawDefinition = newDrawDefinition();
  populateDrawTopology({
    policyDefinitions,
    drawDefinition,
    drawSize,
    drawType,
  });

  const {
    structures: [mainStructure],
  } = getDrawStructures({ drawDefinition, stage: MAIN, stageSequence: 1 });
  const { structureId: mainStructureId } = mainStructure;

  const {
    structures: [consolationStructure],
  } = getDrawStructures({
    drawDefinition,
    stage: CONSOLATION,
    stageSequence: 1,
  });
  const { structureId: consolationStructureId } = consolationStructure;

  attachPolicies({
    policyDefinitions: policyDefinitions ?? SEEDING_POLICY,
    drawDefinition,
  });

  const participants = generateRange(0, participantsCount).map((i) => ({
    participantId: `fmlc-uuid${i + 1}`,
  }));
  const participantIds = participants.map((p) => p.participantId);

  addDrawEntries({ drawDefinition, stage: MAIN, participantIds });
  initializeStructureSeedAssignments({
    structureId: mainStructureId,
    drawDefinition,
    seedsCount,
  });

  // seeds beyond the number of entrants have nobody to assign and are left empty
  generateRange(0, Math.min(seedsCount ?? 0, participants.length)).forEach((i) => {
    const seedNumber = i + 1;
    const participantId = participants[i].participantId;
    assignSeed({
      structureId: mainStructureId,
      drawDefinition,
      participantId,
      seedNumber,
    });
  });

  automatedPositioning({
    tournamentRecord,
    drawDefinition,
    structureId: mainStructureId,
  });

  return { mainStructureId, consolationStructureId, drawDefinition };
}
