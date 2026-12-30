// constants and types
import { MAIN, QUALIFYING } from '@Constants/drawDefinitionConstants';
import type { Structure } from '@Types/tournamentTypes';

/**
 * Where participants enter a draw: a qualifying structure, or the first structure of the main draw. Every other
 * structure is filled by the results of another. Stage is asked as well as sequence, because a consolation can also
 * be the first of its stage.
 */
export function isEntryStructure(structure?: Pick<Structure, 'stage' | 'stageSequence'>): boolean {
  return structure?.stage === QUALIFYING || (structure?.stage === MAIN && structure?.stageSequence === 1);
}
