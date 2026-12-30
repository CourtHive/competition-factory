// constants and types
import { MAIN, QUALIFYING } from '@Constants/drawDefinitionConstants';
import type { Structure } from '@Types/tournamentTypes';

/**
 * A qualifying structure, or the first structure of the main draw. No other structure counts, whether it is filled by
 * the results of another (a consolation, a playoff) or entered directly (a voluntary consolation). Stage is asked as
 * well as sequence, because a consolation can also be the first of its stage.
 */
export function isEntryStructure(structure?: Pick<Structure, 'stage' | 'stageSequence'>): boolean {
  return structure?.stage === QUALIFYING || (structure?.stage === MAIN && structure?.stageSequence === 1);
}
