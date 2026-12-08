// constants and types
import type { DrawDefinition, Structure } from '@Types/tournamentTypes';
import { QUALIFYING } from '@Constants/drawDefinitionConstants';
import { SUCCESS } from '@Constants/resultConstants';

/**
 * Sequences the chain a qualifying structure was attached to: each QUALIFYING structure its qualifiers go on into has
 * a stageSequence at least one more than the structure feeding it, so a structure attached in front of sequence 1 is
 * the chain's sequence 1 and the one it feeds becomes sequence 2.
 *
 * A structure's stageSequence names the pool of entries it draws on. Only the chain attached to is touched, and only
 * upward: a structure of another chain, and a structure whose feeder was removed, keeps its sequence and so its pool.
 */
export function resequenceStructures({
  drawDefinition,
  structureId,
}: {
  drawDefinition: DrawDefinition;
  structureId: string;
}) {
  const structures = drawDefinition.structures ?? [];
  const qualifyingStructure = (id?: string): Structure | undefined =>
    structures.find((structure) => structure.structureId === id && structure.stage === QUALIFYING);

  const visited = new Set<string>();
  let source = qualifyingStructure(structureId);
  while (source && !visited.has(source.structureId)) {
    visited.add(source.structureId);
    const sourceId = source.structureId;
    const link = drawDefinition.links?.find((candidate) => candidate.source.structureId === sourceId);
    const target = qualifyingStructure(link?.target.structureId);
    if (!target) break;
    const sequence = (source.stageSequence ?? 1) + 1;
    if ((target.stageSequence ?? 1) < sequence) target.stageSequence = sequence;
    source = target;
  }

  return { ...SUCCESS };
}
