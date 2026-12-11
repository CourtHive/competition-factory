// constants and types
import type { OutcomeView } from '../types';

/**
 * A winner's next matchUp that was generated with no status at all (a lucky draw's later rounds, an adaptive draw's):
 * it holds no result, no BYE and no exit, and it is written to be played as the winner arrives.
 */
export function unstatusedTarget(target: NonNullable<OutcomeView['targets']['winner']>): boolean {
  return target.matchUpStatus === undefined && !target.holdsResult && !target.hasBye && !target.carriesExit;
}
