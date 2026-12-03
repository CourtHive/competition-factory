import { leavesRoundRobin, traversesByRound } from './linkTraversal';
import { structuresOf } from './structureMembers';

// constants and types
import { CONTAINER, ITEM, POSITION } from '@Constants/drawDefinitionConstants';
import type { DrawDefinition, Structure } from '@Types/tournamentTypes';

/** Empty opposite fields can be removed. Keep an ambiguous object's fields together for operator review. */
export function inspectLegacyDrawShape(draw: DrawDefinition) {
  const redundant: { object: object; key: string }[] = [];
  const conflicts: string[] = [];

  function inspectStructure(structure: Structure) {
    const children = structuresOf(structure);
    const container = structure.structureType === CONTAINER;
    const opposite = container ? ['matchUps', 'positionAssignments'] : ['structures'];
    const fields = opposite.filter((key) => Object.hasOwn(structure, key));
    const unsafe = fields.filter((key) => {
      const value: unknown = Reflect.get(structure, key);
      return !Array.isArray(value) || value.length > 0;
    });
    if (container && !Array.isArray(children)) unsafe.push('structures');
    if (!container && fields.length && structure.structureType !== ITEM) unsafe.push('structureType');
    if (unsafe.length) conflicts.push(`structure ${structure.structureId}: inspect ${unsafe.join(', ')}`);
    else for (const key of fields) redundant.push({ object: structure, key });
    if (Array.isArray(children)) children.forEach(inspectStructure);
  }

  draw.structures?.forEach(inspectStructure);
  for (const link of draw.links ?? []) {
    const source = link?.source;
    if (!source) continue;
    const positions = 'finishingPositions' in source ? source.finishingPositions : undefined;
    if (positions === undefined) {
      if (
        link.linkType === POSITION &&
        !(
          source.roundNumber === 0 &&
          Number.isSafeInteger(source.qualifyingPositions) &&
          (source.qualifyingPositions ?? -1) >= 0
        )
      ) {
        conflicts.push(
          `link ${source.structureId} -> ${link.target?.structureId}: missing finishing positions or qualifying count`,
        );
      }
      continue;
    }
    const round = traversesByRound(link, draw);
    if (Array.isArray(positions) && positions.length && !round) continue;
    const hasSource = draw.structures?.some((structure) => structure.structureId === source.structureId);
    if (
      Array.isArray(positions) &&
      !positions.length &&
      round &&
      hasSource &&
      !leavesRoundRobin(link, draw) &&
      (source.roundNumber ?? 0) > 0
    ) {
      redundant.push({ object: source, key: 'finishingPositions' });
    } else {
      conflicts.push(`link ${source.structureId} -> ${link.target?.structureId}: inspect finishingPositions`);
    }
  }
  return { redundant, conflicts };
}
